import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import {
  CHECKLIST,
  COMPARISON_DISCLAIMER,
  CORRESPONDENCE_CHANNELS,
  CORRESPONDENCE_DIRECTIONS,
  DIRECTORY_SORT_NOTE,
  DOC_KINDS,
  FLORIDA_DISCLOSURE,
  ITEL_AVAILABILITY,
  LOUISIANA_PA_NOTE,
  PACKET_DISCLAIMER,
  SAMPLE_LISTING,
  STATE_IDS,
  guideFor,
  milestoneLabel,
  responseLabel,
  roleShort,
  stateName,
} from './copy.js';
import { comparisonDeltas, emptyComparison, normalizeComparison } from './extract.js';
import { buildProgress, carrierEmail } from './progress.js';
import { checklistReadiness, shingleComparison } from './shingle.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function dbFile() {
  return process.env.CLAIMPACKET_DB || path.join(root, 'data', 'claimpacket.sqlite');
}

export function uploadDir() {
  return process.env.CLAIMPACKET_UPLOADS || path.join(root, 'data', 'uploads');
}

export function openDb() {
  const file = dbFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.mkdirSync(uploadDir(), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA journal_mode = WAL');
  migrate(db);
  const n = db.prepare('SELECT COUNT(*) AS n FROM packets').get().n;
  if (n === 0) seed(db);
  ensureSampleExtras(db);
  ensureSampleProgress(db);
  return db;
}

function migrate(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS packets (
      id TEXT PRIMARY KEY,
      short_id TEXT UNIQUE NOT NULL,
      address TEXT NOT NULL,
      city TEXT NOT NULL,
      state TEXT NOT NULL,
      postal TEXT,
      homeowner_name TEXT NOT NULL,
      homeowner_email TEXT,
      homeowner_phone TEXT,
      date_of_loss TEXT NOT NULL,
      carrier_name TEXT,
      carrier_response TEXT NOT NULL,
      milestone TEXT NOT NULL,
      measurement_notes TEXT,
      is_sample INTEGER NOT NULL DEFAULT 0,
      crm_source TEXT,
      crm_job_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS packets_crm ON packets(crm_source, crm_job_id) WHERE crm_source IS NOT NULL AND crm_job_id IS NOT NULL;
    CREATE TABLE IF NOT EXISTS checklist_items (
      id TEXT PRIMARY KEY,
      packet_id TEXT NOT NULL,
      item_key TEXT NOT NULL,
      sort_order INTEGER NOT NULL,
      status TEXT NOT NULL,
      notes TEXT,
      updated_at TEXT,
      UNIQUE(packet_id, item_key),
      FOREIGN KEY (packet_id) REFERENCES packets(id)
    );
    CREATE TABLE IF NOT EXISTS photos (
      id TEXT PRIMARY KEY,
      packet_id TEXT NOT NULL,
      item_key TEXT,
      tag TEXT NOT NULL,
      stored_name TEXT NOT NULL,
      original_name TEXT NOT NULL,
      caption TEXT,
      uploaded_by_role TEXT,
      uploaded_by_name TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (packet_id) REFERENCES packets(id)
    );
    CREATE TABLE IF NOT EXISTS documents (
      id TEXT PRIMARY KEY,
      packet_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      stored_name TEXT NOT NULL,
      original_name TEXT NOT NULL,
      uploaded_by_role TEXT,
      uploaded_by_name TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (packet_id) REFERENCES packets(id)
    );
    CREATE TABLE IF NOT EXISTS professionals (
      id TEXT PRIMARY KEY,
      role TEXT NOT NULL,
      firm TEXT NOT NULL,
      contact_name TEXT NOT NULL,
      city TEXT NOT NULL,
      state TEXT NOT NULL,
      phone TEXT,
      email TEXT,
      license_label TEXT,
      is_sample INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS authorizations (
      id TEXT PRIMARY KEY,
      packet_id TEXT NOT NULL,
      role TEXT NOT NULL,
      professional_id TEXT,
      invited_email TEXT,
      invited_name TEXT,
      display_name TEXT NOT NULL,
      access_key TEXT NOT NULL,
      granted_at TEXT NOT NULL,
      attested_at TEXT,
      UNIQUE(packet_id, access_key),
      FOREIGN KEY (packet_id) REFERENCES packets(id)
    );
    CREATE TABLE IF NOT EXISTS activity (
      id TEXT PRIMARY KEY,
      packet_id TEXT NOT NULL,
      actor_role TEXT,
      actor_name TEXT,
      summary TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (packet_id) REFERENCES packets(id)
    );
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT
    );
    CREATE TABLE IF NOT EXISTS webhook_events (
      id TEXT PRIMARY KEY,
      direction TEXT NOT NULL,
      event_type TEXT NOT NULL,
      packet_id TEXT,
      status TEXT,
      detail TEXT,
      payload TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS correspondence (
      id TEXT PRIMARY KEY,
      packet_id TEXT NOT NULL,
      occurred_on TEXT NOT NULL,
      channel TEXT NOT NULL,
      direction TEXT NOT NULL,
      sender TEXT NOT NULL,
      subject TEXT NOT NULL,
      body TEXT NOT NULL,
      created_by_role TEXT,
      created_by_name TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (packet_id) REFERENCES packets(id)
    );
    CREATE TABLE IF NOT EXISTS comparisons (
      packet_id TEXT PRIMARY KEY,
      data TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (packet_id) REFERENCES packets(id)
    );
    CREATE TABLE IF NOT EXISTS materials (
      packet_id TEXT PRIMARY KEY,
      itel_report_number TEXT,
      itel_product TEXT,
      itel_availability TEXT,
      shingle_exposure TEXT,
      shingle_length TEXT,
      shingle_type TEXT,
      suggested_product TEXT,
      suggested_exposure TEXT,
      suggested_length TEXT,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (packet_id) REFERENCES packets(id)
    );
  `);
  ensureColumns(db, 'packets', {
    claim_number: 'TEXT',
    sent_to_homeowner_at: 'TEXT',
    sent_to_insurer_at: 'TEXT',
  });
  ensureColumns(db, 'materials', {
    suggested_product: 'TEXT',
    suggested_exposure: 'TEXT',
    suggested_length: 'TEXT',
  });
}

function ensureColumns(db, table, columns) {
  const have = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((column) => column.name));
  for (const [name, type] of Object.entries(columns)) {
    if (!have.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
  }
}

function id(prefix) {
  return `${prefix}_${randomBytes(8).toString('hex')}`;
}

function shortId() {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = randomBytes(6);
  let out = '';
  for (let i = 0; i < 6; i += 1) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

export function nowIso() {
  return new Date().toISOString();
}

function shapePacket(row) {
  if (!row) return null;
  return {
    id: row.id,
    short_id: row.short_id,
    address: row.address,
    city: row.city,
    state: row.state,
    state_name: stateName(row.state),
    postal: row.postal || '',
    homeowner_name: row.homeowner_name,
    homeowner_email: row.homeowner_email || '',
    homeowner_phone: row.homeowner_phone || '',
    date_of_loss: row.date_of_loss,
    carrier_name: row.carrier_name || '',
    carrier_response: row.carrier_response,
    carrier_response_label: responseLabel(row.carrier_response),
    milestone: row.milestone,
    milestone_label: milestoneLabel(row.milestone),
    measurement_notes: row.measurement_notes || '',
    is_sample: !!row.is_sample,
    sample_label: row.is_sample ? 'Sample packet. Not a real claim.' : '',
    crm_source: row.crm_source || '',
    crm_job_id: row.crm_job_id || '',
    claim_number: row.claim_number || '',
    sent_to_homeowner_at: row.sent_to_homeowner_at || null,
    sent_to_insurer_at: row.sent_to_insurer_at || null,
    created_at: row.created_at,
    updated_at: row.updated_at,
    drop_address: `packet-${row.short_id}@docs.claimpacket.com`,
    share_path: `/h/${row.short_id}`,
    workspace_path: `/packets/${row.id}`,
    print_path: `/packets/${row.id}/print`,
  };
}

function log(db, packetId, actor, summary, at) {
  db.prepare(
    `INSERT INTO activity (id, packet_id, actor_role, actor_name, summary, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(id('act'), packetId, actor?.role || 'system', actor?.name || 'ClaimPacket', summary, at || nowIso());
}

function insertChecklist(db, packetId, overrides = {}) {
  const stmt = db.prepare(
    `INSERT INTO checklist_items (id, packet_id, item_key, sort_order, status, notes, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  CHECKLIST.forEach((item, index) => {
    const found = overrides[item.key] || {};
    stmt.run(
      id('chk'),
      packetId,
      item.key,
      index,
      found.status || 'open',
      found.notes || '',
      found.updated_at || null
    );
  });
}

function touch(db, packetId, at) {
  db.prepare('UPDATE packets SET updated_at = ? WHERE id = ?').run(at, packetId);
}

export function listPackets(db, { role, q, state, milestone }) {
  const params = [];
  let sql = 'SELECT p.* FROM packets p';
  const where = [];
  if (role === 'public_adjuster' || role === 'appraiser' || role === 'attorney') {
    sql += ' JOIN authorizations a ON a.packet_id = p.id';
    where.push('a.role = ?');
    params.push(role);
  }
  if (state) {
    where.push('p.state = ?');
    params.push(state);
  }
  if (milestone) {
    where.push('p.milestone = ?');
    params.push(milestone);
  }
  if (q) {
    const like = `%${String(q).replace(/[%_]/g, '').trim()}%`;
    where.push(
      '(p.address LIKE ? OR p.city LIKE ? OR p.homeowner_name LIKE ? OR p.short_id LIKE ? OR p.carrier_name LIKE ? OR p.postal LIKE ?)'
    );
    params.push(like, like, like, like, like, like);
  }
  if (where.length) sql += ` WHERE ${where.join(' AND ')}`;
  sql += ' ORDER BY p.updated_at DESC';
  const rows = db.prepare(sql).all(...params);
  const seen = new Set();
  const packets = [];
  for (const row of rows) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    packets.push(decorateList(db, row));
  }
  let scopeNote =
    'Contractor workspace. Facts, photos, and construction files. The homeowner decides any next step.';
  if (role === 'homeowner') {
    scopeNote =
      'Demo role switcher: every packet in this workspace is listed so you can open the homeowner view. Outside this demo, a homeowner opens only the share link for their own packet.';
  } else if (role === 'public_adjuster' || role === 'appraiser' || role === 'attorney') {
    scopeNote =
      'Only packets a homeowner has explicitly granted to this role are listed. Contractors cannot hand this workspace a shared job list.';
  }
  return { packets, scope_note: scopeNote, demo_scope: role === 'homeowner' };
}

function decorateList(db, row) {
  const packet = shapePacket(row);
  const items = db.prepare('SELECT status FROM checklist_items WHERE packet_id = ?').all(row.id);
  const grants = db
    .prepare('SELECT role, display_name, attested_at, granted_at FROM authorizations WHERE packet_id = ? ORDER BY granted_at')
    .all(row.id);
  return {
    ...packet,
    checklist_total: items.length,
    checklist_reviewed: items.filter((item) => item.status !== 'open').length,
    grants: grants.map((g) => ({
      role: g.role,
      role_label: roleShort(g.role),
      display_name: g.display_name,
      attested_at: g.attested_at,
      granted_at: g.granted_at,
    })),
    progress: buildProgress(
      packet,
      grants.map((g) => ({
        role: g.role,
        role_label: roleShort(g.role),
        display_name: g.display_name,
        granted_at: g.granted_at,
      }))
    ),
  };
}

export function getPacketRow(db, idOrShort) {
  return db.prepare('SELECT * FROM packets WHERE id = ? OR short_id = ?').get(idOrShort, idOrShort);
}

export function canReadPacket(role, packetId, db) {
  if (role === 'contractor' || role === 'homeowner') return true;
  if (!['public_adjuster', 'appraiser', 'attorney'].includes(role)) return false;
  const hit = db
    .prepare('SELECT id FROM authorizations WHERE packet_id = ? AND role = ? LIMIT 1')
    .get(packetId, role);
  return !!hit;
}

export function packetDetail(db, idOrShort) {
  const row = getPacketRow(db, idOrShort);
  if (!row) return null;
  const packet = shapePacket(row);
  const checklist = db
    .prepare('SELECT * FROM checklist_items WHERE packet_id = ? ORDER BY sort_order')
    .all(row.id)
    .map((item) => {
      const meta = CHECKLIST.find((c) => c.key === item.item_key);
      return {
        id: item.id,
        key: item.item_key,
        title: meta?.title || item.item_key,
        prompt: meta?.prompt || '',
        status: item.status,
        notes: item.notes || '',
        updated_at: item.updated_at,
      };
    });
  const photos = db
    .prepare('SELECT * FROM photos WHERE packet_id = ? ORDER BY created_at')
    .all(row.id)
    .map(shapePhoto);
  const documents = db
    .prepare('SELECT * FROM documents WHERE packet_id = ? ORDER BY created_at')
    .all(row.id)
    .map(shapeDoc);
  const authorizations = db
    .prepare(
      `SELECT a.*, pr.firm, pr.city AS pro_city, pr.phone AS pro_phone, pr.email AS pro_email, pr.license_label, pr.is_sample AS pro_sample
       FROM authorizations a
       LEFT JOIN professionals pr ON pr.id = a.professional_id
       WHERE a.packet_id = ?
       ORDER BY a.granted_at`
    )
    .all(row.id)
    .map((a) => ({
      id: a.id,
      role: a.role,
      role_label: roleShort(a.role),
      professional_id: a.professional_id,
      invited_email: a.invited_email || '',
      invited_name: a.invited_name || '',
      display_name: a.display_name,
      firm: a.firm || '',
      city: a.pro_city || '',
      phone: a.pro_phone || '',
      email: a.pro_email || '',
      license_label: a.license_label || '',
      is_sample: a.professional_id ? !!a.pro_sample : false,
      granted_at: a.granted_at,
      attested_at: a.attested_at,
    }));
  const activity = db
    .prepare('SELECT * FROM activity WHERE packet_id = ? ORDER BY created_at DESC')
    .all(row.id)
    .map((a) => ({
      id: a.id,
      actor_role: a.actor_role,
      actor_role_label: roleShort(a.actor_role),
      actor_name: a.actor_name,
      summary: a.summary,
      created_at: a.created_at,
    }));
  const comparison = readComparison(db, row.id);
  const progress = buildProgress(packet, authorizations);
  packet.progress = progress;
  Object.assign(packet, checklistReadiness(checklist));
  return {
    packet,
    checklist,
    photos,
    documents,
    authorizations,
    activity,
    comparison,
    deltas: comparisonDeltas(comparison),
    comparison_disclaimer: COMPARISON_DISCLAIMER,
    correspondence: listCorrespondence(db, row.id),
    materials: readMaterials(db, row.id),
    guide: guideFor(row.state),
    disclaimer: PACKET_DISCLAIMER,
    progress,
    carrier_email: carrierEmail({ packet, documents, comparison }),
  };
}

function shapePhoto(row) {
  return {
    id: row.id,
    tag: row.tag,
    item_key: row.item_key,
    original_name: row.original_name,
    caption: row.caption || '',
    uploaded_by_role: row.uploaded_by_role,
    uploaded_by_name: row.uploaded_by_name,
    created_at: row.created_at,
    url: `/api/files/photos/${row.id}`,
  };
}

function shapeDoc(row) {
  return {
    id: row.id,
    kind: row.kind,
    kind_label: DOC_KINDS[row.kind] || row.kind,
    original_name: row.original_name,
    uploaded_by_role: row.uploaded_by_role,
    uploaded_by_name: row.uploaded_by_name,
    created_at: row.created_at,
    url: `/api/files/documents/${row.id}`,
  };
}

export function manifest(db, idOrShort) {
  const detail = packetDetail(db, idOrShort);
  if (!detail) return null;
  return {
    format: 'claimpacket.manifest.v1',
    exported_at: nowIso(),
    disclaimer: PACKET_DISCLAIMER,
    ...detail,
  };
}

export function createPacket(db, fields, actor, { sample = false, fixed = null, at = null } = {}) {
  const stamp = at || nowIso();
  const packetId = fixed?.id || id('pkt');
  let code = fixed?.short_id || shortId();
  if (!fixed?.short_id) {
    while (db.prepare('SELECT id FROM packets WHERE short_id = ?').get(code)) code = shortId();
  }
  db.prepare(
    `INSERT INTO packets (
      id, short_id, address, city, state, postal, homeowner_name, homeowner_email, homeowner_phone,
      date_of_loss, carrier_name, carrier_response, milestone, measurement_notes, is_sample,
      crm_source, crm_job_id, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'inspection', ?, ?, ?, ?, ?, ?)`
  ).run(
    packetId,
    code,
    fields.address,
    fields.city,
    fields.state,
    fields.postal || '',
    fields.homeowner_name,
    fields.homeowner_email || '',
    fields.homeowner_phone || '',
    fields.date_of_loss,
    fields.carrier_name || '',
    fields.carrier_response,
    fields.measurement_notes || '',
    sample ? 1 : 0,
    fields.crm_source || null,
    fields.crm_job_id || null,
    stamp,
    stamp
  );
  insertChecklist(db, packetId);
  const via = fields.crm_source ? ` from ${fields.crm_source}` : '';
  log(
    db,
    packetId,
    actor,
    sample
      ? 'Sample packet created so the workspace can be demonstrated. Not a real claim.'
      : `Property packet created${via}. Milestone set to Inspection.`,
    stamp
  );
  return packetDetail(db, packetId);
}

export function findByCrm(db, source, jobId) {
  if (!source || !jobId) return null;
  const row = db.prepare('SELECT * FROM packets WHERE crm_source = ? AND crm_job_id = ?').get(source, jobId);
  return row ? shapePacket(row) : null;
}

export function updatePacket(db, packetId, fields, actor) {
  const current = db.prepare('SELECT * FROM packets WHERE id = ?').get(packetId);
  if (!current) return null;
  const next = {
    address: fields.address ?? current.address,
    city: fields.city ?? current.city,
    postal: fields.postal ?? current.postal,
    homeowner_name: fields.homeowner_name ?? current.homeowner_name,
    homeowner_email: fields.homeowner_email ?? current.homeowner_email,
    homeowner_phone: fields.homeowner_phone ?? current.homeowner_phone,
    date_of_loss: fields.date_of_loss ?? current.date_of_loss,
    carrier_name: fields.carrier_name ?? current.carrier_name,
    carrier_response: fields.carrier_response ?? current.carrier_response,
    measurement_notes: fields.measurement_notes ?? current.measurement_notes,
  };
  const stamp = nowIso();
  db.prepare(
    `UPDATE packets SET address=?, city=?, postal=?, homeowner_name=?, homeowner_email=?, homeowner_phone=?,
     date_of_loss=?, carrier_name=?, carrier_response=?, measurement_notes=?, updated_at=? WHERE id=?`
  ).run(
    next.address,
    next.city,
    next.postal,
    next.homeowner_name,
    next.homeowner_email,
    next.homeowner_phone,
    next.date_of_loss,
    next.carrier_name,
    next.carrier_response,
    next.measurement_notes,
    stamp,
    packetId
  );
  log(db, packetId, actor, 'Packet facts updated.', stamp);
  return packetDetail(db, packetId);
}

export function setMilestone(db, packetId, milestone, actor, note) {
  const current = db.prepare('SELECT * FROM packets WHERE id = ?').get(packetId);
  if (!current) return null;
  const stamp = nowIso();
  const sentHomeowner =
    milestone === 'packet_ready' && !current.sent_to_homeowner_at ? stamp : current.sent_to_homeowner_at || null;
  db.prepare('UPDATE packets SET milestone = ?, sent_to_homeowner_at = ?, updated_at = ? WHERE id = ?').run(
    milestone,
    sentHomeowner,
    stamp,
    packetId
  );
  const extra = note ? ` Note: ${note}` : '';
  log(
    db,
    packetId,
    actor,
    `Milestone changed from ${milestoneLabel(current.milestone)} to ${milestoneLabel(milestone)}.${extra}`,
    stamp
  );
  return { previous: current.milestone, packet: shapePacket(db.prepare('SELECT * FROM packets WHERE id = ?').get(packetId)) };
}

export function markSentToInsurer(db, packetId, actor, claimNumber) {
  const current = db.prepare('SELECT * FROM packets WHERE id = ?').get(packetId);
  if (!current) return null;
  const stamp = nowIso();
  const already = Boolean(current.sent_to_insurer_at);
  const sentAt = current.sent_to_insurer_at || stamp;
  const nextClaim = claimNumber ? claimNumber : current.claim_number || '';
  let milestone = current.milestone;
  if (!already && ['inspection', 'packet_ready'].includes(current.milestone)) milestone = 'sent_to_insurer';
  const sentHomeowner = current.sent_to_homeowner_at || null;
  db.prepare(
    `UPDATE packets SET sent_to_insurer_at = ?, sent_to_homeowner_at = ?, claim_number = ?, milestone = ?, updated_at = ? WHERE id = ?`
  ).run(sentAt, sentHomeowner, nextClaim, milestone, stamp, packetId);
  if (!already) {
    log(db, packetId, actor, 'Homeowner marked this packet as sent to the insurance company.', sentAt);
    if (milestone !== current.milestone) {
      log(
        db,
        packetId,
        actor,
        `Milestone changed from ${milestoneLabel(current.milestone)} to ${milestoneLabel(milestone)}.`,
        stamp
      );
    }
  } else if (nextClaim !== (current.claim_number || '')) {
    log(db, packetId, actor, 'Homeowner updated the claim number on the packet.', stamp);
  }
  return { detail: packetDetail(db, packetId), already_sent: already, previous: current.milestone };
}

export function updateChecklist(db, packetId, key, status, notes, actor) {
  const item = db.prepare('SELECT * FROM checklist_items WHERE packet_id = ? AND item_key = ?').get(packetId, key);
  if (!item) return null;
  const stamp = nowIso();
  db.prepare('UPDATE checklist_items SET status = ?, notes = ?, updated_at = ? WHERE id = ?').run(
    status,
    notes,
    stamp,
    item.id
  );
  touch(db, packetId, stamp);
  const meta = CHECKLIST.find((c) => c.key === key);
  log(db, packetId, actor, `Checklist · ${meta?.title || key} marked ${statusLabel(status)}.`, stamp);
  return packetDetail(db, packetId);
}

function statusLabel(status) {
  return { open: 'Not reviewed', observed: 'Observed', concern: 'Concern noted', na: 'Not applicable' }[status] || status;
}

export function addPhoto(db, packetId, file, meta, actor) {
  const stamp = nowIso();
  const photoId = id('pho');
  db.prepare(
    `INSERT INTO photos (id, packet_id, item_key, tag, stored_name, original_name, caption, uploaded_by_role, uploaded_by_name, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    photoId,
    packetId,
    meta.item_key || null,
    meta.tag,
    file.stored_name,
    file.original_name,
    meta.caption || '',
    actor.role,
    actor.name,
    stamp
  );
  touch(db, packetId, stamp);
  log(db, packetId, actor, `Photo uploaded (${meta.tag}): ${file.original_name}.`, stamp);
  return packetDetail(db, packetId);
}

export function addDocument(db, packetId, file, kind, actor) {
  const stamp = nowIso();
  const docId = id('doc');
  db.prepare(
    `INSERT INTO documents (id, packet_id, kind, stored_name, original_name, uploaded_by_role, uploaded_by_name, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(docId, packetId, kind, file.stored_name, file.original_name, actor.role, actor.name, stamp);
  touch(db, packetId, stamp);
  log(db, packetId, actor, `File uploaded · ${DOC_KINDS[kind] || kind}: ${file.original_name}.`, stamp);
  return packetDetail(db, packetId);
}

function optionLabel(list, id) {
  return list.find((item) => item.id === id)?.label || id || '';
}

export function readComparison(db, packetId) {
  const row = db.prepare('SELECT data FROM comparisons WHERE packet_id = ?').get(packetId);
  if (!row) return emptyComparison();
  try {
    return normalizeComparison(JSON.parse(row.data));
  } catch {
    return emptyComparison();
  }
}

export function saveComparison(db, packetId, raw, actor, { reason } = {}) {
  const data = normalizeComparison(raw);
  const stamp = nowIso();
  db.prepare(
    `INSERT INTO comparisons (packet_id, data, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(packet_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`
  ).run(packetId, JSON.stringify(data), stamp);
  touch(db, packetId, stamp);
  log(db, packetId, actor, reason || 'Comparison figures updated.', stamp);
  return packetDetail(db, packetId);
}

function listCorrespondence(db, packetId) {
  return db
    .prepare('SELECT * FROM correspondence WHERE packet_id = ? ORDER BY occurred_on DESC, created_at DESC')
    .all(packetId)
    .map((row) => ({
      id: row.id,
      occurred_on: row.occurred_on,
      channel: row.channel,
      channel_label: optionLabel(CORRESPONDENCE_CHANNELS, row.channel),
      direction: row.direction,
      direction_label: optionLabel(CORRESPONDENCE_DIRECTIONS, row.direction),
      sender: row.sender,
      subject: row.subject,
      body: row.body,
      created_by_role: row.created_by_role,
      created_by_name: row.created_by_name,
      created_at: row.created_at,
    }));
}

export function addCorrespondence(db, packetId, fields, actor) {
  const stamp = nowIso();
  db.prepare(
    `INSERT INTO correspondence (
      id, packet_id, occurred_on, channel, direction, sender, subject, body, created_by_role, created_by_name, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id('cor'),
    packetId,
    fields.occurred_on,
    fields.channel,
    fields.direction,
    fields.sender,
    fields.subject,
    fields.body,
    actor.role,
    actor.name,
    stamp
  );
  touch(db, packetId, stamp);
  log(db, packetId, actor, `Correspondence logged · ${fields.occurred_on} ${fields.channel}: ${fields.subject}.`, stamp);
  return packetDetail(db, packetId);
}

function emptyMaterials() {
  return {
    itel_report_number: '',
    itel_product: '',
    itel_availability: '',
    itel_availability_label: '',
    shingle_exposure: '',
    shingle_length: '',
    shingle_type: '',
    suggested_product: '',
    suggested_exposure: '',
    suggested_length: '',
    shingle_comparison: shingleComparison({}),
    updated_at: '',
  };
}

function shapeMaterials(row) {
  if (!row) return emptyMaterials();
  return {
    itel_report_number: row.itel_report_number || '',
    itel_product: row.itel_product || '',
    itel_availability: row.itel_availability || '',
    itel_availability_label: optionLabel(ITEL_AVAILABILITY, row.itel_availability),
    shingle_exposure: row.shingle_exposure || '',
    shingle_length: row.shingle_length || '',
    shingle_type: row.shingle_type || '',
    suggested_product: row.suggested_product || '',
    suggested_exposure: row.suggested_exposure || '',
    suggested_length: row.suggested_length || '',
    shingle_comparison: shingleComparison(row),
    updated_at: row.updated_at || '',
  };
}

export function readMaterials(db, packetId) {
  return shapeMaterials(db.prepare('SELECT * FROM materials WHERE packet_id = ?').get(packetId));
}

export function saveMaterials(db, packetId, fields, actor) {
  const stamp = nowIso();
  const availability = ITEL_AVAILABILITY.some((item) => item.id === fields.itel_availability) ? fields.itel_availability : '';
  db.prepare(
    `INSERT INTO materials (
      packet_id, itel_report_number, itel_product, itel_availability, shingle_exposure, shingle_length, shingle_type,
      suggested_product, suggested_exposure, suggested_length, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(packet_id) DO UPDATE SET
      itel_report_number = excluded.itel_report_number,
      itel_product = excluded.itel_product,
      itel_availability = excluded.itel_availability,
      shingle_exposure = excluded.shingle_exposure,
      shingle_length = excluded.shingle_length,
      shingle_type = excluded.shingle_type,
      suggested_product = excluded.suggested_product,
      suggested_exposure = excluded.suggested_exposure,
      suggested_length = excluded.suggested_length,
      updated_at = excluded.updated_at`
  ).run(
    packetId,
    fields.itel_report_number || '',
    fields.itel_product || '',
    availability,
    fields.shingle_exposure || '',
    fields.shingle_length || '',
    fields.shingle_type || '',
    fields.suggested_product || '',
    fields.suggested_exposure || '',
    fields.suggested_length || '',
    stamp
  );
  touch(db, packetId, stamp);
  log(db, packetId, actor, 'Shingle measurements and ITEL fields updated.', stamp);
  return packetDetail(db, packetId);
}

export function getPhoto(db, photoId) {
  return db.prepare('SELECT * FROM photos WHERE id = ?').get(photoId);
}

export function getDocument(db, docId) {
  return db.prepare('SELECT * FROM documents WHERE id = ?').get(docId);
}

export function addNote(db, packetId, note, actor) {
  const stamp = nowIso();
  touch(db, packetId, stamp);
  log(db, packetId, actor, `Status note: ${note}`, stamp);
  return packetDetail(db, packetId);
}

export function listDirectory(db, state) {
  const guide = guideFor(state);
  const people = db
    .prepare('SELECT * FROM professionals WHERE state = ? ORDER BY firm COLLATE NOCASE')
    .all(state);
  const groups = [];
  const order = guide.pa_hidden
    ? ['appraiser', 'attorney']
    : ['public_adjuster', 'appraiser', 'attorney'];
  for (const role of order) {
    const rows = people.filter((p) => p.role === role);
    groups.push({
      role,
      title: roleShort(role),
      statutory_note: role === 'public_adjuster' && state === 'LA' ? LOUISIANA_PA_NOTE : null,
      people: rows.map(shapePro),
    });
  }
  return {
    state,
    state_name: stateName(state),
    sort: 'alphabetical',
    sort_note: DIRECTORY_SORT_NOTE,
    pa_hidden: guide.pa_hidden,
    alabama_note: guide.alabama_note,
    florida_disclosure: state === 'FL' ? FLORIDA_DISCLOSURE : null,
    groups,
  };
}

function shapePro(row) {
  return {
    id: row.id,
    role: row.role,
    role_label: roleShort(row.role),
    firm: row.firm,
    contact_name: row.contact_name,
    city: row.city,
    state: row.state,
    phone: row.phone,
    email: row.email,
    license_label: row.license_label,
    is_sample: !!row.is_sample,
    sample_label: SAMPLE_LISTING,
    statutory_note: row.role === 'public_adjuster' && row.state === 'LA' ? LOUISIANA_PA_NOTE : null,
  };
}

export function getProfessional(db, proId) {
  const row = db.prepare('SELECT * FROM professionals WHERE id = ?').get(proId);
  return row ? shapePro(row) : null;
}

export function grantAccess(db, packetId, spec) {
  const packet = db.prepare('SELECT * FROM packets WHERE id = ?').get(packetId);
  if (!packet) return null;
  const stamp = nowIso();
  const accessKey = spec.professional_id
    ? `${spec.role}:${spec.professional_id}`
    : `${spec.role}:email:${spec.invited_email.toLowerCase()}`;
  const existing = db
    .prepare('SELECT * FROM authorizations WHERE packet_id = ? AND access_key = ?')
    .get(packetId, accessKey);
  if (existing) {
    return { detail: packetDetail(db, packetId), already_granted: true, authorization_id: existing.id };
  }
  const authId = id('auth');
  db.prepare(
    `INSERT INTO authorizations (
      id, packet_id, role, professional_id, invited_email, invited_name, display_name, access_key, granted_at, attested_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`
  ).run(
    authId,
    packetId,
    spec.role,
    spec.professional_id || null,
    spec.invited_email || null,
    spec.invited_name || null,
    spec.display_name,
    accessKey,
    stamp
  );
  const homeowner = { role: 'homeowner', name: packet.homeowner_name };
  log(
    db,
    packetId,
    homeowner,
    `Homeowner granted read-only packet access to ${spec.display_name} (${roleShort(spec.role)}).`,
    stamp
  );
  if (['inspection', 'packet_ready', 'sent_to_insurer'].includes(packet.milestone)) {
    db.prepare('UPDATE packets SET milestone = ?, updated_at = ? WHERE id = ?').run('pro_authorized', stamp, packetId);
    log(
      db,
      packetId,
      homeowner,
      'Milestone changed from the contractor stage to Pro Authorized because the homeowner granted access.',
      stamp
    );
  } else {
    touch(db, packetId, stamp);
  }
  return { detail: packetDetail(db, packetId), already_granted: false, authorization_id: authId, previous: packet.milestone };
}

export function attest(db, packetId, authorizationId, actor) {
  const row = db
    .prepare('SELECT * FROM authorizations WHERE id = ? AND packet_id = ? AND role = ?')
    .get(authorizationId, packetId, 'appraiser');
  if (!row) return null;
  if (row.attested_at) {
    return { detail: packetDetail(db, packetId), already: true };
  }
  const stamp = nowIso();
  db.prepare('UPDATE authorizations SET attested_at = ? WHERE id = ?').run(stamp, row.id);
  touch(db, packetId, stamp);
  log(
    db,
    packetId,
    actor,
    `Accepted read-only access as an independent appraiser and attested: ${actor.attestation}`,
    stamp
  );
  return { detail: packetDetail(db, packetId), already: false };
}

export function appraiserUnlocked(db, packetId) {
  const row = db
    .prepare(
      `SELECT id FROM authorizations
       WHERE packet_id = ? AND role = 'appraiser' AND attested_at IS NOT NULL LIMIT 1`
    )
    .get(packetId);
  return !!row;
}

export function lookupPackets(db, address) {
  const raw = String(address || '').trim();
  if (raw.length < 3) return [];
  const stop = new Set(['street', 'road', 'avenue', 'drive', 'lane', 'court', 'blvd', 'boulevard', 'the', 'and', 'texas', 'florida', 'alabama', 'louisiana', 'mississippi']);
  const tokens = raw
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 2 && !stop.has(t));
  const number = raw.match(/\d{2,6}/);
  const rows = db.prepare('SELECT * FROM packets').all();
  return rows
    .map((row) => {
      const hay = `${row.address} ${row.city} ${row.state} ${row.postal} ${row.homeowner_name}`.toLowerCase();
      let score = 0;
      for (const token of tokens) if (hay.includes(token)) score += token.length > 4 ? 2 : 1;
      if (number && row.address.toLowerCase().includes(number[0])) score += 4;
      return { row, score };
    })
    .filter((item) => item.score >= 4)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .map((item) => decorateList(db, item.row));
}

export function getSetting(db, key, fallback = '') {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : fallback;
}

export function setSetting(db, key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
    key,
    value
  );
}

export function recordWebhook(db, event) {
  const stamp = nowIso();
  db.prepare(
    `INSERT INTO webhook_events (id, direction, event_type, packet_id, status, detail, payload, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id('wh'),
    event.direction,
    event.event_type,
    event.packet_id || null,
    event.status || '',
    (event.detail || '').slice(0, 500),
    JSON.stringify(event.payload || {}).slice(0, 20000),
    stamp
  );
  return stamp;
}

export function listWebhookEvents(db) {
  return db
    .prepare('SELECT * FROM webhook_events ORDER BY created_at DESC LIMIT 40')
    .all()
    .map((row) => ({
      id: row.id,
      direction: row.direction,
      event_type: row.event_type,
      packet_id: row.packet_id,
      status: row.status,
      detail: row.detail,
      created_at: row.created_at,
    }));
}

export function buildTextPdf(lines) {
  return buildPdf(lines);
}

function buildPdf(lines) {
  const safe = lines.map((line) => String(line).replace(/[()\\]/g, ' ').slice(0, 90));
  const stream = safe.map((line, i) => `BT /F1 11 Tf 56 ${740 - i * 16} Td (${line}) Tj ET`).join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let body = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((obj, index) => {
    offsets.push(Buffer.byteLength(body, 'latin1'));
    body += `${index + 1} 0 obj\n${obj}\nendobj\n`;
  });
  const xref = Buffer.byteLength(body, 'latin1');
  body += `xref\n0 ${objects.length + 1}\n`;
  body += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i += 1) {
    body += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(body, 'latin1');
}

function writeSvg(file, title, subtitle) {
  const esc = (value) =>
    String(value).replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch]));
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800">
  <rect width="1200" height="800" fill="#e6ded0"/>
  <rect x="36" y="36" width="1128" height="728" fill="none" stroke="#1c3d5a" stroke-width="6"/>
  <text x="72" y="130" font-family="Georgia, serif" font-size="28" fill="#8d4528">SAMPLE PHOTO</text>
  <text x="72" y="210" font-family="Georgia, serif" font-size="42" fill="#1a2330">${esc(title)}</text>
  <text x="72" y="270" font-family="Georgia, serif" font-size="24" fill="#4a5562">${esc(subtitle)}</text>
  <text x="72" y="700" font-family="Georgia, serif" font-size="18" fill="#4a5562">Generated for the ClaimPacket demo. Not a field photograph.</text>
</svg>`;
  fs.writeFileSync(file, svg);
}

function seed(db) {
  const dir = uploadDir();
  db.exec('BEGIN');
  try {
    seedProfessionals(db);
    seedPackets(db, dir);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function seedProfessionals(db) {
  const stmt = db.prepare(
    `INSERT INTO professionals (id, role, firm, contact_name, city, state, phone, email, license_label, is_sample)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
  );
  const rows = [
    ['pro_pa_harper', 'public_adjuster', 'Harper Claims Review, LLC', 'Casey Harper', 'Austin', 'TX', '(512) 555-0142', 'casey.harper.sample@example.com'],
    ['pro_pa_mesa', 'public_adjuster', 'Mesa Verde Adjusting', 'Luis Ortega', 'Dallas', 'TX', '(214) 555-0177', 'luis.ortega.sample@example.com'],
    ['pro_pa_palm', 'public_adjuster', 'Palm Ledger Adjusting', 'Andrea Palm', 'Tampa', 'FL', '(813) 555-0108', 'andrea.palm.sample@example.com'],
    ['pro_pa_sawgrass', 'public_adjuster', 'Sawgrass Claims Co.', 'Devon Shaw', 'Jacksonville', 'FL', '(904) 555-0190', 'devon.shaw.sample@example.com'],
    ['pro_pa_bayou', 'public_adjuster', 'Bayou Flat Fee Adjusting', 'Camille Broussard', 'Baton Rouge', 'LA', '(225) 555-0133', 'camille.broussard.sample@example.com'],
    ['pro_pa_redstick', 'public_adjuster', 'Red Stick Claims Desk', 'Andre Boudreaux', 'New Orleans', 'LA', '(504) 555-0186', 'andre.boudreaux.sample@example.com'],
    ['pro_pa_gulfplain', 'public_adjuster', 'Gulf Plain Adjusting', 'Nina Patel', 'Biloxi', 'MS', '(228) 555-0115', 'nina.patel.sample@example.com'],
    ['pro_pa_delta', 'public_adjuster', 'Delta Claims Office', 'Chris Mallory', 'Jackson', 'MS', '(601) 555-0164', 'chris.mallory.sample@example.com'],
    ['pro_ap_redriver', 'appraiser', 'Red River Appraisal Group', 'Samir Shah', 'Dallas', 'TX', '(214) 555-0120', 'samir.shah.sample@example.com'],
    ['pro_ap_hill', 'appraiser', 'Hill Country Appraisal', 'Elena Briggs', 'San Antonio', 'TX', '(210) 555-0199', 'elena.briggs.sample@example.com'],
    ['pro_ap_coastal', 'appraiser', 'Coastal Independent Appraisal', 'Mark Adelson', 'Orlando', 'FL', '(407) 555-0144', 'mark.adelson.sample@example.com'],
    ['pro_ap_bayline', 'appraiser', 'Bayline Appraisal', 'Joyce Nguyen', 'St. Petersburg', 'FL', '(727) 555-0181', 'joyce.nguyen.sample@example.com'],
    ['pro_ap_crescent', 'appraiser', 'Crescent Appraisal Panel', 'Paul Treme', 'New Orleans', 'LA', '(504) 555-0102', 'paul.treme.sample@example.com'],
    ['pro_ap_teche', 'appraiser', 'Teche Appraisal', 'Anne Hebert', 'Lafayette', 'LA', '(337) 555-0170', 'anne.hebert.sample@example.com'],
    ['pro_ap_magnolia', 'appraiser', 'Magnolia Impartial Appraisal', 'Ruth Colbert', 'Jackson', 'MS', '(601) 555-0138', 'ruth.colbert.sample@example.com'],
    ['pro_ap_pine', 'appraiser', 'Pine Belt Appraisal', 'Greg Sims', 'Hattiesburg', 'MS', '(601) 555-0193', 'greg.sims.sample@example.com'],
    ['pro_ap_wiregrass', 'appraiser', 'Wiregrass Appraisal', 'Dana Holt', 'Montgomery', 'AL', '(334) 555-0118', 'dana.holt.sample@example.com'],
    ['pro_ap_mobiledelta', 'appraiser', 'Mobile Delta Appraisal', 'Omar Farrell', 'Mobile', 'AL', '(251) 555-0155', 'omar.farrell.sample@example.com'],
    ['pro_at_brazos', 'attorney', 'Brazos Property Counsel', 'Tom Garza', 'Austin', 'TX', '(512) 555-0166', 'tom.garza.sample@example.com'],
    ['pro_at_llano', 'attorney', 'Llano Street Law', 'Maya Ellison', 'Houston', 'TX', '(713) 555-0128', 'maya.ellison.sample@example.com'],
    ['pro_at_calusa', 'attorney', 'Calusa Property Law', 'Victor Ramos', 'Fort Myers', 'FL', '(239) 555-0149', 'victor.ramos.sample@example.com'],
    ['pro_at_oakmarsh', 'attorney', 'Oak Marsh Law, PLLC', 'Peter Oak', 'Tampa', 'FL', '(813) 555-0174', 'peter.oak.sample@example.com'],
    ['pro_at_serrano', 'attorney', 'Serrano & Hale, P.A.', 'Lucia Serrano', 'Miami', 'FL', '(305) 555-0107', 'lucia.serrano.sample@example.com'],
    ['pro_at_stjohns', 'attorney', 'St. Johns Coverage Counsel', 'Hannah Brooks', 'Jacksonville', 'FL', '(904) 555-0188', 'hannah.brooks.sample@example.com'],
    ['pro_at_atch', 'attorney', 'Atchafalaya Law Group', 'Claire Fontenot', 'Lafayette', 'LA', '(337) 555-0122', 'claire.fontenot.sample@example.com'],
    ['pro_at_feliciana', 'attorney', 'Feliciana Coverage Law', 'Ben Walsh', 'Baton Rouge', 'LA', '(225) 555-0196', 'ben.walsh.sample@example.com'],
    ['pro_at_deltabench', 'attorney', 'Delta Bench Law', 'Alicia Grant', 'Jackson', 'MS', '(601) 555-0111', 'alicia.grant.sample@example.com'],
    ['pro_at_gulfport', 'attorney', 'Gulfport Property Counsel', 'Noah Pierce', 'Gulfport', 'MS', '(228) 555-0160', 'noah.pierce.sample@example.com'],
    ['pro_at_cahaba', 'attorney', 'Cahaba Counsel', 'Irene Brooks', 'Birmingham', 'AL', '(205) 555-0136', 'irene.brooks.sample@example.com'],
    ['pro_at_mobilebay', 'attorney', 'Mobile Bay Law Office', 'Seth Karn', 'Mobile', 'AL', '(251) 555-0184', 'seth.karn.sample@example.com'],
  ];
  for (const row of rows) {
    if (!STATE_IDS.includes(row[5])) throw new Error(`Bad seed state ${row[5]}`);
    stmt.run(...row, 'Sample listing — not a real license');
  }
}

function seedPackets(db, dir) {
  const system = { role: 'system', name: 'ClaimPacket sample data' };

  const tx = createPacket(
    db,
    {
      address: '1842 Westheimer Rd',
      city: 'Houston',
      state: 'TX',
      postal: '77098',
      homeowner_name: 'Elena Vasquez',
      homeowner_email: 'elena.vasquez.sample@example.com',
      homeowner_phone: '(713) 555-0148',
      date_of_loss: '2026-05-16',
      carrier_name: 'Hartwell Mutual (sample)',
      carrier_response: 'partial_payment',
    },
    system,
    { sample: true, fixed: { id: 'pkt_tx_westheimer', short_id: 'tx1842' }, at: '2026-05-20T15:10:00.000Z' }
  );
  applyChecklist(db, tx.packet.id, {
    slopes: ['concern', 'South slope shows granule loss and exposed mat on several laminated shingles. North slope covering is intact.', '2026-05-21T18:05:00.000Z'],
    elevations: ['observed', 'All four elevations viewed. Front gutter is detached at the northeast corner.', '2026-05-21T18:12:00.000Z'],
    ridge_hip: ['concern', 'Ridge cap is cracked along the east ridge, about 18 feet.', '2026-05-21T18:20:00.000Z'],
    soft_metals: ['concern', 'Pipe jacks on the south slope are split. Dryer vent is dented.', '2026-05-21T18:28:00.000Z'],
    flashing: ['observed', 'Step flashing at the side wall is present. No daylight noted from the interior at that wall.', '2026-05-21T18:36:00.000Z'],
    interior: ['observed', 'Ceiling stain in the upstairs hall. Dry at the time of the visit. Homeowner says the stain appeared after the May 16 storm.', '2026-05-21T18:44:00.000Z'],
    notes: ['observed', 'Rear slope is steep and was viewed from the eave and a ladder. No test squares were cut. Weather was clear.', '2026-05-21T18:50:00.000Z'],
  }, { role: 'contractor', name: 'Alex Ruiz (demo)' });

  const la = createPacket(
    db,
    {
      address: '906 Bordeaux St',
      city: 'New Orleans',
      state: 'LA',
      postal: '70115',
      homeowner_name: 'Marcus and Amina Landry',
      homeowner_email: 'marcus.landry.sample@example.com',
      homeowner_phone: '(504) 555-0172',
      date_of_loss: '2026-09-11',
      carrier_name: 'Parish Harbor Insurance (sample)',
      carrier_response: 'full_denial',
      measurement_notes:
        'Imported Hover file lists 42.6 squares and 186 feet of ridge. Transcribed by the contractor from that file. Not calculated in ClaimPacket.',
    },
    system,
    { sample: true, fixed: { id: 'pkt_la_bordeaux', short_id: 'la0906' }, at: '2026-09-14T14:00:00.000Z' }
  );
  applyChecklist(db, la.packet.id, {
    slopes: ['concern', 'Wind-lifted tabs on the west slope. Several shingles creased at the nail line.', '2026-09-15T16:00:00.000Z'],
    elevations: ['observed', 'Front and side elevations walked. Rear alley elevation viewed from the fence.', '2026-09-15T16:10:00.000Z'],
    ridge_hip: ['observed', 'Hip caps on the front hip are seated. Ridge is intact.', '2026-09-15T16:18:00.000Z'],
    soft_metals: ['concern', 'Valley metal on the north intersection is creased and open at the lower end.', '2026-09-15T16:26:00.000Z'],
    flashing: ['concern', 'Chimney counterflashing is lifted on the uphill side.', '2026-09-15T16:34:00.000Z'],
    interior: ['concern', 'Dining room ceiling stain is still damp at the edges on the day of the visit.', '2026-09-15T16:42:00.000Z'],
    notes: ['observed', 'Attic access was offered. Decking around the chimney chase looks darkened. No core samples taken.', '2026-09-15T16:50:00.000Z'],
  }, { role: 'contractor', name: 'Alex Ruiz (demo)' });
  db.prepare('UPDATE packets SET milestone = ?, measurement_notes = ?, updated_at = ? WHERE id = ?').run(
    'packet_ready',
    'Imported Hover file lists 42.6 squares and 186 feet of ridge. Transcribed by the contractor from that file. Not calculated in ClaimPacket.',
    '2026-09-16T15:00:00.000Z',
    la.packet.id
  );
  log(db, la.packet.id, { role: 'contractor', name: 'Alex Ruiz (demo)' }, 'Milestone changed from Inspection to Homeowner Packet Ready.', '2026-09-16T15:00:00.000Z');

  const fl = createPacket(
    db,
    {
      address: '4418 W Bay Court Ave',
      city: 'Tampa',
      state: 'FL',
      postal: '33611',
      homeowner_name: 'Priya Nandakumar',
      homeowner_email: 'priya.nandakumar.sample@example.com',
      homeowner_phone: '(813) 555-0194',
      date_of_loss: '2026-10-09',
      carrier_name: 'Bay Palmetto Insurance (sample)',
      carrier_response: 'pending',
      measurement_notes:
        'EagleView PDF on this packet lists 31.2 squares. Figure transcribed from the imported file. Not calculated in ClaimPacket.',
    },
    system,
    { sample: true, fixed: { id: 'pkt_fl_baycourt', short_id: 'fl4418' }, at: '2026-10-12T13:20:00.000Z' }
  );
  applyChecklist(db, fl.packet.id, {
    slopes: ['observed', 'Laminated shingles on all slopes. Granule loss in the gutters. No missing shingle fields.', '2026-10-13T15:00:00.000Z'],
    elevations: ['observed', 'Four elevations photographed from the ground and the eaves.', '2026-10-13T15:08:00.000Z'],
    ridge_hip: ['concern', 'Hip cap on the garage is unseated for about 8 feet.', '2026-10-13T15:16:00.000Z'],
    soft_metals: ['observed', 'Pipe jacks are intact. Box vent lids are seated.', '2026-10-13T15:22:00.000Z'],
    flashing: ['observed', 'Headwall flashing at the second story is face-nailed and painted.', '2026-10-13T15:30:00.000Z'],
    interior: ['na', 'Homeowner reports no interior stains. None observed in the rooms that were opened.', '2026-10-13T15:36:00.000Z'],
    notes: ['observed', 'Visit made two days after a wind and rain event. Roof surface was dry.', '2026-10-13T15:44:00.000Z'],
  }, { role: 'contractor', name: 'Alex Ruiz (demo)' });
  db.prepare('UPDATE packets SET milestone = ?, updated_at = ? WHERE id = ?').run('packet_ready', '2026-10-14T18:00:00.000Z', fl.packet.id);
  log(db, fl.packet.id, { role: 'contractor', name: 'Alex Ruiz (demo)' }, 'Milestone changed from Inspection to Homeowner Packet Ready.', '2026-10-14T18:00:00.000Z');

  const al = createPacket(
    db,
    {
      address: '210 Dauphin St',
      city: 'Mobile',
      state: 'AL',
      postal: '36602',
      homeowner_name: 'James Whitaker',
      homeowner_email: 'james.whitaker.sample@example.com',
      homeowner_phone: '(251) 555-0160',
      date_of_loss: '2026-04-02',
      carrier_name: 'Gulf Line Insurance (sample)',
      carrier_response: 'partial_payment',
    },
    system,
    { sample: true, fixed: { id: 'pkt_al_dauphin', short_id: 'al0210' }, at: '2026-04-08T16:40:00.000Z' }
  );
  applyChecklist(db, al.packet.id, {
    slopes: ['concern', 'Hail bruises on the south and west slopes. Soft metal vents are marked.', '2026-04-09T17:00:00.000Z'],
    elevations: ['observed', 'Street elevation and west elevation walked. Rear slope not walked; pitch noted from the ground.', '2026-04-09T17:12:00.000Z'],
    ridge_hip: ['open', '', null],
    soft_metals: ['concern', 'Turbine vent lid is creased. Pipe jack on the west slope is split.', '2026-04-09T17:24:00.000Z'],
    flashing: ['open', '', null],
    interior: ['observed', 'No interior stains in the front rooms. Attic was not entered.', '2026-04-09T17:30:00.000Z'],
    notes: ['observed', 'Inspection paused before ridge and flashing photos. Return visit not yet logged.', '2026-04-09T17:36:00.000Z'],
  }, { role: 'contractor', name: 'Alex Ruiz (demo)' });

  seedFile(db, dir, tx.packet.id, 'photo', 'sample-tx-slope.svg', 'South slope granules.svg', 'slopes', 'slopes', 'South slope, granule loss', { role: 'contractor', name: 'Alex Ruiz (demo)' }, '2026-05-21T19:00:00.000Z', 'South slope', 'Sample field image for 1842 Westheimer Rd');
  seedFile(db, dir, tx.packet.id, 'photo', 'sample-tx-ridge.svg', 'East ridge cap.svg', 'ridge_hip', 'ridge_hip', 'Cracked ridge cap', { role: 'contractor', name: 'Alex Ruiz (demo)' }, '2026-05-21T19:04:00.000Z', 'East ridge', 'Sample field image for 1842 Westheimer Rd');
  seedFile(db, dir, tx.packet.id, 'doc', 'sample-tx-carrier.pdf', 'SAMPLE carrier letter — Hartwell Mutual.pdf', null, null, null, { role: 'contractor', name: 'Alex Ruiz (demo)' }, '2026-05-22T14:00:00.000Z', null, null, 'carrier_letter', [
    'SAMPLE DOCUMENT — not a real carrier letter',
    'ClaimPacket demo packet tx1842',
    '1842 Westheimer Rd, Houston, TX 77098',
    'Homeowner: Elena Vasquez (sample)',
    'Carrier response tag on the packet: Partial Payment',
    'This file stands in for a letter imported from the carrier.',
  ]);
  seedFile(db, dir, tx.packet.id, 'doc', 'sample-tx-estimate.pdf', 'SAMPLE repair estimate.pdf', null, null, null, { role: 'contractor', name: 'Alex Ruiz (demo)' }, '2026-05-22T14:10:00.000Z', null, null, 'estimate', [
    'SAMPLE DOCUMENT — not a real estimate',
    'Repair / construction estimate placeholder',
    '1842 Westheimer Rd, Houston, TX',
    'ClaimPacket does not price the work in this file.',
  ]);

  seedFile(db, dir, la.packet.id, 'photo', 'sample-la-interior.svg', 'Dining room ceiling.svg', 'interior', 'interior', 'Damp stain at the dining room ceiling', { role: 'contractor', name: 'Alex Ruiz (demo)' }, '2026-09-15T17:10:00.000Z', 'Interior moisture', '906 Bordeaux St sample image');
  seedFile(db, dir, la.packet.id, 'doc', 'sample-la-hover.pdf', 'SAMPLE Hover report — 906 Bordeaux.pdf', null, null, null, { role: 'contractor', name: 'Alex Ruiz (demo)' }, '2026-09-15T20:00:00.000Z', null, null, 'hover', [
    'SAMPLE DOCUMENT — not a Hover measurement',
    '906 Bordeaux St, New Orleans, LA 70115',
    'Placeholder so the packet can show an imported measurement file.',
    'Any squares listed in the packet notes were typed by the contractor.',
  ]);
  seedFile(db, dir, la.packet.id, 'doc', 'sample-la-storm.pdf', 'SAMPLE storm date-of-loss report.pdf', null, null, null, { role: 'contractor', name: 'Alex Ruiz (demo)' }, '2026-09-15T20:08:00.000Z', null, null, 'storm_report', [
    'SAMPLE DOCUMENT — not a weather report',
    'Date of loss on the packet: 2026-09-11',
    'New Orleans, LA',
    'Import your own storm report. This file is a demo placeholder.',
  ]);

  seedFile(db, dir, fl.packet.id, 'doc', 'sample-fl-eagleview.pdf', 'SAMPLE EagleView — 4418 W Bay Court.pdf', null, null, null, { role: 'contractor', name: 'Alex Ruiz (demo)' }, '2026-10-13T19:12:00.000Z', null, null, 'eagleview', [
    'SAMPLE DOCUMENT — not an EagleView report',
    '4418 W Bay Court Ave, Tampa, FL 33611',
    'Placeholder for an imported aerial measurement PDF.',
  ]);
  seedFile(db, dir, fl.packet.id, 'doc', 'sample-fl-xact.pdf', 'SAMPLE Xactimate PDF.pdf', null, null, null, { role: 'public_adjuster', name: 'Andrea Palm (sample)' }, '2026-10-20T15:30:00.000Z', null, null, 'xactimate_pdf', [
    'SAMPLE DOCUMENT — not an Xactimate estimate',
    'Uploaded on the sample public adjuster workspace.',
    'Palm Ledger Adjusting is a fictional directory listing.',
  ]);

  seedFile(db, dir, al.packet.id, 'photo', 'sample-al-vent.svg', 'West pipe jack.svg', 'soft_metals', 'soft_metals', 'Split pipe jack on the west slope', { role: 'contractor', name: 'Alex Ruiz (demo)' }, '2026-04-09T18:00:00.000Z', 'Soft metals', '210 Dauphin St sample image');

  grantSeed(db, fl.packet.id, 'pro_pa_palm', '2026-10-16T19:05:00.000Z');
  db.prepare('UPDATE packets SET milestone = ?, updated_at = ? WHERE id = ?').run('in_review', '2026-10-20T15:40:00.000Z', fl.packet.id);
  log(
    db,
    fl.packet.id,
    { role: 'public_adjuster', name: 'Andrea Palm (sample)' },
    'Milestone changed from Pro Authorized to In Review. Note: Sample status note — imported measurement file is on the packet. This note is demo data.',
    '2026-10-20T15:40:00.000Z'
  );

  grantSeed(db, al.packet.id, 'pro_ap_wiregrass', '2026-04-20T15:00:00.000Z');
  grantSeed(db, al.packet.id, 'pro_at_cahaba', '2026-04-21T15:12:00.000Z');
}

function applyChecklist(db, packetId, map, actor) {
  for (const [key, value] of Object.entries(map)) {
    const [status, notes, at] = value;
    if (status === 'open' && !notes) continue;
    db.prepare('UPDATE checklist_items SET status = ?, notes = ?, updated_at = ? WHERE packet_id = ? AND item_key = ?').run(
      status,
      notes,
      at,
      packetId,
      key
    );
    if (status !== 'open') {
      const meta = CHECKLIST.find((item) => item.key === key);
      log(db, packetId, actor, `Checklist · ${meta.title} marked ${statusLabel(status)}.`, at);
    }
  }
}

function seedFile(db, dir, packetId, type, stored, original, itemKey, tag, caption, actor, at, svgTitle, svgSubtitle, kind, pdfLines) {
  const full = path.join(dir, stored);
  if (type === 'photo') writeSvg(full, svgTitle, svgSubtitle);
  else fs.writeFileSync(full, buildPdf(pdfLines));
  if (type === 'photo') {
    db.prepare(
      `INSERT INTO photos (id, packet_id, item_key, tag, stored_name, original_name, caption, uploaded_by_role, uploaded_by_name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id('pho'), packetId, itemKey, tag, stored, original, caption, actor.role, actor.name, at);
    log(db, packetId, actor, `Photo uploaded (${tag}): ${original}.`, at);
  } else {
    db.prepare(
      `INSERT INTO documents (id, packet_id, kind, stored_name, original_name, uploaded_by_role, uploaded_by_name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id('doc'), packetId, kind, stored, original, actor.role, actor.name, at);
    log(db, packetId, actor, `File uploaded · ${DOC_KINDS[kind]}: ${original}.`, at);
  }
}

function grantSeed(db, packetId, professionalId, at) {
  const pro = db.prepare('SELECT * FROM professionals WHERE id = ?').get(professionalId);
  const packet = db.prepare('SELECT * FROM packets WHERE id = ?').get(packetId);
  const accessKey = `${pro.role}:${pro.id}`;
  db.prepare(
    `INSERT INTO authorizations (
      id, packet_id, role, professional_id, invited_email, invited_name, display_name, access_key, granted_at, attested_at
    ) VALUES (?, ?, ?, ?, NULL, NULL, ?, ?, ?, NULL)`
  ).run(id('auth'), packetId, pro.role, pro.id, `${pro.firm} · ${pro.contact_name}`, accessKey, at);
  const homeowner = { role: 'homeowner', name: packet.homeowner_name };
  log(db, packetId, homeowner, `Homeowner granted read-only packet access to ${pro.firm} · ${pro.contact_name} (${roleShort(pro.role)}).`, at);
  db.prepare('UPDATE packets SET milestone = ?, updated_at = ? WHERE id = ?').run('pro_authorized', at, packetId);
  log(db, packetId, homeowner, 'Milestone changed from the contractor stage to Pro Authorized because the homeowner granted access.', at);
}

const ON = { drip_edge: true, ice_water: true, starter: true, ridge_cap: true, steep_high: true, overhead_profit: true };

function measurementLines(block) {
  const area = Math.round(Number(block.squares) * 100);
  return [
    'SAMPLE DOCUMENT — demo measurement file',
    `${block.report_label} report`,
    `Total Roof Area: ${area.toLocaleString('en-US')} sq ft`,
    `Squares: ${block.squares}`,
    `Predominant Pitch: ${block.pitch}`,
    `Ridge: ${block.ridge_lf} ft`,
    `Hip: ${block.hip_lf} ft`,
    `Valley: ${block.valley_lf} ft`,
    `Eave: ${block.eave_lf} ft`,
    `Rake: ${block.rake_lf} ft`,
    `Waste: ${block.waste_pct}%`,
  ];
}

function flagLines(flags) {
  const rows = [
    ['Drip Edge', flags.drip_edge],
    ['Ice & Water', flags.ice_water],
    ['Starter', flags.starter],
    ['Ridge Cap', flags.ridge_cap],
    ['Steep/High', flags.steep_high],
    ['O&P', flags.overhead_profit],
  ];
  return rows.filter((row) => row[1] === true || row[1] === false).map((row) => `${row[0]}: ${row[1] ? 'Included' : 'Not included'}`);
}

function moneyLine(label, value) {
  const formatted = Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${label}: $${formatted}`;
}

function contractorLines(block) {
  return [
    'SAMPLE DOCUMENT — demo contractor estimate',
    'Contractor Estimate',
    moneyLine('Total RCV', block.rcv),
    `Roof Squares: ${block.squares}`,
    `Waste: ${block.waste_pct}%`,
    ...flagLines(block.flags),
  ];
}

function carrierLines(block) {
  return [
    'SAMPLE DOCUMENT — demo carrier estimate',
    'Carrier Estimate / Scope',
    moneyLine('Carrier RCV', block.rcv),
    moneyLine('Carrier ACV', block.acv),
    moneyLine('Deductible', block.deductible),
    moneyLine('Recoverable Depreciation', block.recoverable_depreciation),
    moneyLine('Non-Recoverable Depreciation', block.non_recoverable_depreciation),
    `Squares Allowed: ${block.squares}`,
    ...flagLines(block.flags),
  ];
}

const SAMPLE_PROGRESS = [
  {
    id: 'pkt_tx_westheimer',
    claim_number: 'HW-441908',
    sent_to_homeowner_at: '2026-05-23T16:00:00.000Z',
    sent_to_insurer_at: '2026-05-28T18:20:00.000Z',
    upgrade_from: 'inspection',
    upgrade_to: 'sent_to_insurer',
  },
  {
    id: 'pkt_la_bordeaux',
    claim_number: 'PH-220671',
    sent_to_homeowner_at: '2026-09-16T15:00:00.000Z',
    sent_to_insurer_at: null,
  },
  {
    id: 'pkt_fl_baycourt',
    claim_number: 'BP-778214',
    sent_to_homeowner_at: '2026-10-14T18:00:00.000Z',
    sent_to_insurer_at: '2026-10-15T14:10:00.000Z',
  },
  {
    id: 'pkt_al_dauphin',
    claim_number: 'GL-190442',
    sent_to_homeowner_at: '2026-04-12T17:00:00.000Z',
    sent_to_insurer_at: '2026-04-18T15:40:00.000Z',
  },
];

function ensureSampleProgress(db) {
  for (const spec of SAMPLE_PROGRESS) {
    const row = db.prepare('SELECT * FROM packets WHERE id = ?').get(spec.id);
    if (!row) continue;
    const sentHome = row.sent_to_homeowner_at || spec.sent_to_homeowner_at;
    const sentInsurer = spec.sent_to_insurer_at ? row.sent_to_insurer_at || spec.sent_to_insurer_at : row.sent_to_insurer_at;
    const claim = row.claim_number || spec.claim_number;
    let milestone = row.milestone;
    if (spec.upgrade_from && row.milestone === spec.upgrade_from && !row.sent_to_insurer_at) milestone = spec.upgrade_to;
    const changed =
      sentHome !== row.sent_to_homeowner_at ||
      (sentInsurer || null) !== (row.sent_to_insurer_at || null) ||
      claim !== (row.claim_number || '') ||
      milestone !== row.milestone;
    if (!changed) continue;
    db.prepare(
      'UPDATE packets SET sent_to_homeowner_at = ?, sent_to_insurer_at = ?, claim_number = ?, milestone = ? WHERE id = ?'
    ).run(sentHome, sentInsurer || null, claim, milestone, spec.id);
    const homeowner = { role: 'homeowner', name: row.homeowner_name };
    if (!row.sent_to_insurer_at && sentInsurer) {
      log(db, spec.id, homeowner, 'Homeowner marked this packet as sent to the insurance company.', sentInsurer);
    }
    if (milestone !== row.milestone) {
      log(
        db,
        spec.id,
        homeowner,
        `Milestone changed from ${milestoneLabel(row.milestone)} to ${milestoneLabel(milestone)}.`,
        sentInsurer || sentHome
      );
    }
  }
}

function ensureSampleExtras(db) {
  const dir = uploadDir();
  const samples = samplePacketExtras();
  for (const spec of samples) {
    const packet = db.prepare('SELECT id FROM packets WHERE id = ?').get(spec.id);
    if (!packet) continue;
    let added = false;
    if (!db.prepare('SELECT packet_id FROM comparisons WHERE packet_id = ?').get(spec.id)) {
      db.prepare('INSERT INTO comparisons (packet_id, data, updated_at) VALUES (?, ?, ?)').run(
        spec.id,
        JSON.stringify(normalizeComparison(spec.comparison)),
        spec.stamp
      );
      if (spec.rewrite) {
        const row = db.prepare('SELECT stored_name FROM documents WHERE packet_id = ? AND original_name = ?').get(spec.id, spec.rewrite.name);
        if (row) fs.writeFileSync(path.join(dir, path.basename(row.stored_name)), buildPdf(spec.rewrite.lines));
      }
      added = true;
    }
    if (!db.prepare('SELECT packet_id FROM materials WHERE packet_id = ?').get(spec.id)) {
      const material = spec.materials;
      db.prepare(
        `INSERT INTO materials (
          packet_id, itel_report_number, itel_product, itel_availability, shingle_exposure, shingle_length, shingle_type,
          suggested_product, suggested_exposure, suggested_length, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        spec.id,
        material.itel_report_number,
        material.itel_product,
        material.itel_availability,
        material.shingle_exposure,
        material.shingle_length,
        material.shingle_type,
        material.suggested_product || '',
        material.suggested_exposure || '',
        material.suggested_length || '',
        spec.stamp
      );
      added = true;
    } else if (spec.materials?.suggested_exposure) {
      const current = db.prepare('SELECT suggested_product, suggested_exposure, suggested_length FROM materials WHERE packet_id = ?').get(spec.id);
      if (current && !current.suggested_product && !current.suggested_exposure && !current.suggested_length) {
        db.prepare(
          'UPDATE materials SET suggested_product = ?, suggested_exposure = ?, suggested_length = ? WHERE packet_id = ?'
        ).run(spec.materials.suggested_product || '', spec.materials.suggested_exposure || '', spec.materials.suggested_length || '', spec.id);
      }
    }
    if (db.prepare('SELECT COUNT(*) AS n FROM correspondence WHERE packet_id = ?').get(spec.id).n === 0) {
      const insert = db.prepare(
        `INSERT INTO correspondence (
          id, packet_id, occurred_on, channel, direction, sender, subject, body, created_by_role, created_by_name, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'contractor', 'Alex Ruiz (demo)', ?)`
      );
      for (const entry of spec.letters) {
        insert.run(id('cor'), spec.id, entry.occurred_on, entry.channel, entry.direction, entry.sender, entry.subject, entry.body, entry.at);
      }
      added = true;
    }
    for (const file of spec.files) {
      if (db.prepare('SELECT id FROM documents WHERE packet_id = ? AND original_name = ?').get(spec.id, file.name)) continue;
      const full = path.join(dir, file.stored);
      if (!fs.existsSync(full)) fs.writeFileSync(full, buildPdf(file.lines));
      db.prepare(
        `INSERT INTO documents (id, packet_id, kind, stored_name, original_name, uploaded_by_role, uploaded_by_name, created_at)
         VALUES (?, ?, ?, ?, ?, 'contractor', 'Alex Ruiz (demo)', ?)`
      ).run(id('doc'), spec.id, file.kind, file.stored, file.name, file.at);
      added = true;
    }
    if (added) {
      log(
        db,
        spec.id,
        { role: 'system', name: 'ClaimPacket sample data' },
        'Sample insurance documents, carrier correspondence, comparison figures, and shingle measurements are on this packet. Demo data.',
        spec.stamp
      );
    }
  }
}

function samplePacketExtras() {
  const txMeasure = {
    source: 'SAMPLE EagleView — 1842 Westheimer.pdf',
    auto: true,
    report_label: 'EagleView',
    squares: 28.4,
    pitch: '6/12',
    ridge_lf: 42,
    hip_lf: 64,
    valley_lf: 18,
    eave_lf: 156,
    rake_lf: 88,
    waste_pct: 12,
  };
  const txContractor = {
    source: 'SAMPLE contractor estimate — Westheimer.pdf',
    auto: true,
    rcv: 16840,
    squares: 28.4,
    waste_pct: 15,
    flags: { ...ON },
  };
  const txCarrier = {
    source: 'SAMPLE carrier estimate — Hartwell.pdf',
    auto: true,
    rcv: 11250,
    acv: 8900,
    deductible: 1500,
    recoverable_depreciation: 2350,
    non_recoverable_depreciation: 0,
    squares: 21.7,
    flags: { drip_edge: true, ice_water: false, starter: true, ridge_cap: true, steep_high: false, overhead_profit: false },
  };
  const laMeasure = {
    source: 'SAMPLE Hover report — 906 Bordeaux.pdf',
    auto: true,
    report_label: 'Hover',
    squares: 42.6,
    pitch: '7/12',
    ridge_lf: 186,
    hip_lf: 74,
    valley_lf: 41,
    eave_lf: 210,
    rake_lf: 96,
    waste_pct: 14,
  };
  const laContractor = {
    source: 'SAMPLE contractor estimate — Bordeaux.pdf',
    auto: true,
    rcv: 24680,
    squares: 42.6,
    waste_pct: 17,
    flags: { ...ON, steep_high: false },
  };
  const laCarrier = {
    source: 'SAMPLE carrier estimate — Parish Harbor.pdf',
    auto: true,
    rcv: 18420,
    acv: 12110,
    deductible: 2500,
    recoverable_depreciation: 3810,
    non_recoverable_depreciation: 0,
    squares: 36.1,
    flags: { drip_edge: true, ice_water: false, starter: true, ridge_cap: true, steep_high: false, overhead_profit: false },
  };
  const flMeasure = {
    source: 'SAMPLE EagleView — 4418 W Bay Court.pdf',
    auto: true,
    report_label: 'EagleView',
    squares: 31.2,
    pitch: '5/12',
    ridge_lf: 58,
    hip_lf: 92,
    valley_lf: 22,
    eave_lf: 168,
    rake_lf: 70,
    waste_pct: 10,
  };
  const flContractor = {
    source: 'SAMPLE contractor estimate — Bay Court.pdf',
    auto: true,
    rcv: 14275,
    squares: 31.2,
    waste_pct: 12,
    flags: { ...ON, steep_high: false },
  };
  const flCarrier = {
    source: 'SAMPLE carrier estimate — Bay Palmetto.pdf',
    auto: true,
    rcv: 9800,
    acv: 7600,
    deductible: 1000,
    recoverable_depreciation: 1200,
    non_recoverable_depreciation: 0,
    squares: 24.8,
    flags: { drip_edge: false, ice_water: true, starter: true, ridge_cap: true, steep_high: false, overhead_profit: false },
  };
  const alMeasure = {
    source: 'SAMPLE EagleView — 210 Dauphin.pdf',
    auto: true,
    report_label: 'EagleView',
    squares: 22,
    pitch: '8/12',
    ridge_lf: 36,
    hip_lf: 28,
    valley_lf: 12,
    eave_lf: 120,
    rake_lf: 64,
    waste_pct: 18,
  };
  const alContractor = {
    source: 'SAMPLE contractor estimate — Dauphin.pdf',
    auto: true,
    rcv: 13150,
    squares: 22,
    waste_pct: 20,
    flags: { ...ON },
  };
  const alCarrier = {
    source: 'SAMPLE carrier estimate — Gulf Line.pdf',
    auto: true,
    rcv: 9020,
    acv: 6400,
    deductible: 1000,
    recoverable_depreciation: 1620,
    non_recoverable_depreciation: 0,
    squares: 18.5,
    flags: { drip_edge: true, ice_water: false, starter: true, ridge_cap: false, steep_high: false, overhead_profit: false },
  };

  return [
    {
      id: 'pkt_tx_westheimer',
      stamp: '2026-06-02T18:00:00.000Z',
      comparison: { measurement: txMeasure, contractor: txContractor, carrier: txCarrier },
      materials: {
        itel_report_number: 'ITEL-48221',
        itel_product: 'Owens Corning Supreme 3-tab (sample)',
        itel_availability: 'discontinued',
        shingle_exposure: '5"',
        shingle_length: '36"',
        shingle_type: '3-Tab (English 36")',
        suggested_product: 'Owens Corning TruDefinition Duration (sample)',
        suggested_exposure: '5-5/8"',
        suggested_length: '39-3/8"',
      },
      letters: [
        {
          occurred_on: '2026-05-19',
          channel: 'email',
          direction: 'from_carrier',
          sender: 'Hartwell Mutual claims desk',
          subject: 'Partial payment notice',
          body: 'The carrier email says a partial payment was issued and names line items the estimate did not price. The message is stored as received.',
          at: '2026-05-19T15:10:00.000Z',
        },
        {
          occurred_on: '2026-05-22',
          channel: 'phone',
          direction: 'from_contractor',
          sender: 'Alex Ruiz',
          subject: 'Call with Elena Vasquez',
          body: 'Homeowner said the upstairs hall stain appeared after the May 16 storm. No figures were changed on this call.',
          at: '2026-05-22T16:00:00.000Z',
        },
        {
          occurred_on: '2026-06-02',
          channel: 'portal',
          direction: 'from_carrier',
          sender: 'Hartwell portal',
          subject: 'Estimate file posted',
          body: 'A carrier estimate file was posted on the portal. The file is stored with the insurance documents.',
          at: '2026-06-02T18:00:00.000Z',
        },
      ],
      files: [
        docFile('sample-tx-eagleview.pdf', txMeasure.source, 'eagleview', '2026-05-21T20:00:00.000Z', measurementLines(txMeasure)),
        docFile('sample-tx-contractor.pdf', txContractor.source, 'estimate', '2026-05-22T14:20:00.000Z', contractorLines(txContractor)),
        docFile('sample-tx-carrier-est.pdf', txCarrier.source, 'carrier_estimate', '2026-06-02T18:05:00.000Z', carrierLines(txCarrier)),
        docFile('sample-tx-dec.pdf', 'SAMPLE policy declarations — Hartwell.pdf', 'policy_dec', '2026-05-18T14:00:00.000Z', [
          'SAMPLE DOCUMENT — demo declarations page',
          'Policy Declarations Page',
          'Named insured: Elena Vasquez (sample)',
          'Property: 1842 Westheimer Rd, Houston, TX 77098',
          'Carrier: Hartwell Mutual (sample)',
        ]),
        docFile('sample-tx-partial.pdf', 'SAMPLE partial approval letter — Hartwell.pdf', 'denial_letter', '2026-05-19T15:12:00.000Z', [
          'SAMPLE DOCUMENT — demo carrier letter',
          'Denial or Partial Approval Letter',
          'The letter states a partial payment was issued.',
        ]),
        docFile('sample-tx-payment.pdf', 'SAMPLE payment summary — Hartwell.pdf', 'payment_summary', '2026-05-19T15:20:00.000Z', [
          'SAMPLE DOCUMENT — demo payment summary',
          'Payment / Check Summary',
          'A payment figure is listed on the carrier summary. This file does not interpret it.',
        ]),
        docFile('sample-tx-itel.pdf', 'SAMPLE ITEL report — Westheimer.pdf', 'itel_report', '2026-05-21T20:30:00.000Z', [
          'SAMPLE DOCUMENT — demo ITEL report',
          'ITEL Report # ITEL-48221',
          'Identified Product: Owens Corning Supreme 3-tab (sample)',
          'Availability: Discontinued',
        ]),
      ],
    },
    {
      id: 'pkt_la_bordeaux',
      stamp: '2026-09-22T16:00:00.000Z',
      comparison: { measurement: laMeasure, contractor: laContractor, carrier: laCarrier },
      rewrite: { name: laMeasure.source, lines: measurementLines(laMeasure) },
      materials: {
        itel_report_number: 'ITEL-50918',
        itel_product: 'CertainTeed Landmark (sample)',
        itel_availability: 'available',
        shingle_exposure: '5 5/8"',
        shingle_length: '39 3/8"',
        shingle_type: 'Architectural / Laminate (Metric 39 3/8")',
        suggested_product: 'CertainTeed Landmark (sample)',
        suggested_exposure: '5 5/8"',
        suggested_length: '39 3/8"',
      },
      letters: [
        {
          occurred_on: '2026-09-18',
          channel: 'letter',
          direction: 'from_carrier',
          sender: 'Parish Harbor claims',
          subject: 'Denial letter received',
          body: 'The letter states the claim was denied. The letter is stored with the insurance documents. This log does not interpret the denial.',
          at: '2026-09-18T14:00:00.000Z',
        },
        {
          occurred_on: '2026-09-20',
          channel: 'email',
          direction: 'to_carrier',
          sender: 'Marcus Landry',
          subject: 'Homeowner reply sent',
          body: 'Homeowner email asks the carrier to confirm the denial letter date and the claim number printed on the letter.',
          at: '2026-09-20T15:00:00.000Z',
        },
        {
          occurred_on: '2026-09-22',
          channel: 'phone',
          direction: 'from_adjuster',
          sender: 'Field adjuster',
          subject: 'Adjuster visit note',
          body: 'Adjuster note says the west slope was photographed on September 12. The note is stored as written.',
          at: '2026-09-22T16:00:00.000Z',
        },
      ],
      files: [
        docFile('sample-la-contractor.pdf', laContractor.source, 'estimate', '2026-09-16T16:00:00.000Z', contractorLines(laContractor)),
        docFile('sample-la-carrier-est.pdf', laCarrier.source, 'carrier_estimate', '2026-09-18T14:10:00.000Z', carrierLines(laCarrier)),
        docFile('sample-la-dec.pdf', 'SAMPLE policy declarations — Parish Harbor.pdf', 'policy_dec', '2026-09-14T15:00:00.000Z', [
          'SAMPLE DOCUMENT — demo declarations page',
          'Policy Declarations Page',
          'Named insured: Marcus and Amina Landry (sample)',
          'Property: 906 Bordeaux St, New Orleans, LA 70115',
        ]),
        docFile('sample-la-denial.pdf', 'SAMPLE denial letter — Parish Harbor.pdf', 'denial_letter', '2026-09-18T14:05:00.000Z', [
          'SAMPLE DOCUMENT — demo denial letter',
          'Denial or Partial Approval Letter',
          'The letter states the claim was denied.',
        ]),
        docFile('sample-la-itel.pdf', 'SAMPLE ITEL report — Bordeaux.pdf', 'itel_report', '2026-09-15T20:20:00.000Z', [
          'SAMPLE DOCUMENT — demo ITEL report',
          'ITEL Report # ITEL-50918',
          'Identified Product: CertainTeed Landmark (sample)',
          'Availability: Available',
        ]),
      ],
    },
    {
      id: 'pkt_fl_baycourt',
      stamp: '2026-10-21T15:00:00.000Z',
      comparison: { measurement: flMeasure, contractor: flContractor, carrier: flCarrier },
      rewrite: { name: flMeasure.source, lines: measurementLines(flMeasure) },
      materials: {
        itel_report_number: 'ITEL-51004',
        itel_product: 'GAF Timberline HDZ (sample)',
        itel_availability: 'available',
        shingle_exposure: '5 7/8"',
        shingle_length: '40"',
        shingle_type: 'Architectural / Laminate (Metric 40")',
        suggested_product: 'GAF Timberline HDZ (sample)',
        suggested_exposure: '5 7/8"',
        suggested_length: '40"',
      },
      letters: [
        {
          occurred_on: '2026-10-15',
          channel: 'email',
          direction: 'from_carrier',
          sender: 'Bay Palmetto claims desk',
          subject: 'Claim received',
          body: 'The carrier email says the claim was received and is pending. No payment figure is in the message.',
          at: '2026-10-15T14:00:00.000Z',
        },
        {
          occurred_on: '2026-10-18',
          channel: 'portal',
          direction: 'from_carrier',
          sender: 'Bay Palmetto portal',
          subject: 'Preliminary scope posted',
          body: 'A preliminary carrier scope file appeared on the portal. The squares and dollar figures from that file are on the comparison card.',
          at: '2026-10-18T16:00:00.000Z',
        },
        {
          occurred_on: '2026-10-21',
          channel: 'email',
          direction: 'from_adjuster',
          sender: 'Andrea Palm (sample)',
          subject: 'File note from the public adjuster',
          body: 'Sample note: the imported EagleView file lists 31.2 squares. The figure was transcribed. This is demo data.',
          at: '2026-10-21T15:00:00.000Z',
        },
      ],
      files: [
        docFile('sample-fl-contractor.pdf', flContractor.source, 'estimate', '2026-10-14T18:10:00.000Z', contractorLines(flContractor)),
        docFile('sample-fl-carrier-est.pdf', flCarrier.source, 'carrier_estimate', '2026-10-18T16:05:00.000Z', carrierLines(flCarrier)),
        docFile('sample-fl-dec.pdf', 'SAMPLE policy declarations — Bay Palmetto.pdf', 'policy_dec', '2026-10-12T14:00:00.000Z', [
          'SAMPLE DOCUMENT — demo declarations page',
          'Policy Declarations Page',
          'Named insured: Priya Nandakumar (sample)',
          'Property: 4418 W Bay Court Ave, Tampa, FL 33611',
        ]),
        docFile('sample-fl-itel.pdf', 'SAMPLE ITEL report — Bay Court.pdf', 'itel_report', '2026-10-13T19:30:00.000Z', [
          'SAMPLE DOCUMENT — demo ITEL report',
          'ITEL Report # ITEL-51004',
          'Identified Product: GAF Timberline HDZ (sample)',
          'Availability: Available',
        ]),
      ],
    },
    {
      id: 'pkt_al_dauphin',
      stamp: '2026-04-18T17:00:00.000Z',
      comparison: { measurement: alMeasure, contractor: alContractor, carrier: alCarrier },
      materials: {
        itel_report_number: 'ITEL-44702',
        itel_product: 'TAMKO Elite Glass-Seal (sample)',
        itel_availability: 'similar_match',
        shingle_exposure: '5"',
        shingle_length: '36"',
        shingle_type: '3-Tab (English 36")',
        suggested_product: 'GAF Timberline HDZ (sample)',
        suggested_exposure: '5-5/8"',
        suggested_length: '39-3/8"',
      },
      letters: [
        {
          occurred_on: '2026-04-12',
          channel: 'letter',
          direction: 'from_carrier',
          sender: 'Gulf Line claims',
          subject: 'Partial payment letter',
          body: 'The letter states a partial payment was issued. The letter is stored as an insurance document.',
          at: '2026-04-12T15:00:00.000Z',
        },
        {
          occurred_on: '2026-04-15',
          channel: 'email',
          direction: 'from_homeowner',
          sender: 'James Whitaker',
          subject: 'Photos sent to the carrier',
          body: 'Homeowner email says photos of the south slope were attached for the carrier file.',
          at: '2026-04-15T16:00:00.000Z',
        },
        {
          occurred_on: '2026-04-18',
          channel: 'phone',
          direction: 'from_contractor',
          sender: 'Alex Ruiz',
          subject: 'Inspection pause',
          body: 'Contractor note: ridge and flashing photos were not taken on April 9. A return visit is not scheduled in this log.',
          at: '2026-04-18T17:00:00.000Z',
        },
      ],
      files: [
        docFile('sample-al-eagleview.pdf', alMeasure.source, 'eagleview', '2026-04-09T18:10:00.000Z', measurementLines(alMeasure)),
        docFile('sample-al-contractor.pdf', alContractor.source, 'estimate', '2026-04-10T15:00:00.000Z', contractorLines(alContractor)),
        docFile('sample-al-carrier-est.pdf', alCarrier.source, 'carrier_estimate', '2026-04-12T15:10:00.000Z', carrierLines(alCarrier)),
        docFile('sample-al-dec.pdf', 'SAMPLE policy declarations — Gulf Line.pdf', 'policy_dec', '2026-04-08T17:00:00.000Z', [
          'SAMPLE DOCUMENT — demo declarations page',
          'Policy Declarations Page',
          'Named insured: James Whitaker (sample)',
          'Property: 210 Dauphin St, Mobile, AL 36602',
        ]),
        docFile('sample-al-partial.pdf', 'SAMPLE partial approval letter — Gulf Line.pdf', 'denial_letter', '2026-04-12T15:12:00.000Z', [
          'SAMPLE DOCUMENT — demo carrier letter',
          'Denial or Partial Approval Letter',
          'The letter states a partial payment was issued.',
        ]),
        docFile('sample-al-payment.pdf', 'SAMPLE payment summary — Gulf Line.pdf', 'payment_summary', '2026-04-12T15:20:00.000Z', [
          'SAMPLE DOCUMENT — demo payment summary',
          'Payment / Check Summary',
          'A payment figure is listed on the carrier summary.',
        ]),
        docFile('sample-al-itel.pdf', 'SAMPLE ITEL report — Dauphin.pdf', 'itel_report', '2026-04-09T18:20:00.000Z', [
          'SAMPLE DOCUMENT — demo ITEL report',
          'ITEL Report # ITEL-44702',
          'Identified Product: TAMKO Elite Glass-Seal (sample)',
          'Availability: Similar Match Only',
        ]),
      ],
    },
  ];
}

function docFile(stored, name, kind, at, lines) {
  return { stored, name, kind, at, lines };
}
