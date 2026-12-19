import fs from 'node:fs';
import path from 'node:path';
import { timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import multer from 'multer';
import {
  ATTESTATION,
  CARRIER_RESPONSES,
  CHECKLIST,
  CHECK_STATUS,
  COMPARISON_DISCLAIMER,
  CORRESPONDENCE_CHANNELS,
  CORRESPONDENCE_DIRECTIONS,
  DOC_KINDS,
  FIELD_DOC_KINDS,
  HARD_RULE,
  HOMEOWNER_UPLOAD_KINDS,
  INSURANCE_DOC_KINDS,
  ITEL_AVAILABILITY,
  MATERIALS_NOTE,
  MILESTONES,
  PACKET_DISCLAIMER,
  PHOTO_TAGS,
  PRODUCT_LINE,
  PRO_ROLES,
  ROLE_DOC_KINDS,
  ROLE_IDS,
  ROLES,
  SCOPE_FLAGS,
  SHINGLE_EXPOSURES,
  SHINGLE_LENGTHS,
  SHINGLE_TYPES,
  STATE_IDS,
  STATES,
  guideFor,
  milestoneLabel,
  normalizeResponse,
  roleLabel,
  stateName,
} from './copy.js';
import {
  addCorrespondence,
  addDocument,
  addNote,
  addPhoto,
  appraiserUnlocked,
  attest,
  canReadPacket,
  createPacket,
  findByCrm,
  getDocument,
  getPacketRow,
  getPhoto,
  getProfessional,
  getSetting,
  grantAccess,
  listDirectory,
  listPackets,
  listWebhookEvents,
  lookupPackets,
  manifest,
  openDb,
  packetDetail,
  readComparison,
  recordWebhook,
  saveComparison,
  saveMaterials,
  markSentToInsurer,
  setMilestone,
  setSetting,
  updateChecklist,
  updatePacket,
  uploadDir,
} from './db.js';
import { applyParsed, extractPdfText, parseByKind } from './extract.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 8787);

class HttpError extends Error {
  constructor(status, message, extra) {
    super(message);
    this.status = status;
    this.extra = extra || null;
  }
}

const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);
const DOC_EXT = new Set([...IMAGE_EXT, '.pdf', '.esx', '.txt', '.csv', '.doc', '.docx', '.xls', '.xlsx', '.zip']);
const EXTRACTABLE_KINDS = new Set(['eagleview', 'hover', 'roofr', 'measurement_report', 'estimate', 'carrier_estimate']);
const RECORD_ROLES = new Set(['contractor', 'homeowner', 'public_adjuster']);

function clean(value, max) {
  return String(value ?? '').replace(/[\u0000\r\n]+/g, ' ').trim().slice(0, max);
}

function cleanMultiline(value, max) {
  return String(value ?? '').replace(/\u0000/g, '').trim().slice(0, max);
}

function requireState(value) {
  const raw = clean(value, 32);
  const upper = raw.toUpperCase();
  if (STATE_IDS.includes(upper)) return upper;
  const byName = STATES.find((s) => s.name.toLowerCase() === raw.toLowerCase());
  if (byName) return byName.id;
  throw new HttpError(400, 'State must be TX, FL, MS, LA, or AL.');
}

function requireDate(value, label = 'Date of loss') {
  const date = clean(value, 32).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new HttpError(400, `${label} must be YYYY-MM-DD.`);
  const parsed = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) throw new HttpError(400, 'Date of loss is not a real date.');
  return date;
}

function optionalEmail(value) {
  const email = clean(value, 160).toLowerCase();
  if (!email) return '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Enter a valid email address.');
  return email;
}

function readCookie(req, name) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(/;\s*/)) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq) === name) {
      try {
        return decodeURIComponent(part.slice(eq + 1));
      } catch {
        return part.slice(eq + 1);
      }
    }
  }
  return '';
}

function actorFrom(req) {
  const role = clean(req.get('x-claimpacket-role') || readCookie(req, 'cp_role') || 'contractor', 40);
  if (!ROLE_IDS.includes(role)) throw new HttpError(400, 'Unknown role.');
  const name = clean(req.get('x-claimpacket-actor') || readCookie(req, 'cp_actor') || '', 80) || roleLabel(role);
  return { role, name };
}

function publicBase(req) {
  const proto = clean(req.get('x-forwarded-proto') || req.protocol || 'http', 12).split(',')[0];
  const host = clean(req.get('x-forwarded-host') || req.get('host') || `localhost:${PORT}`, 200);
  return `${proto}://${host}`;
}

function packetLinks(req, packet) {
  const base = publicBase(req);
  return {
    ...packet,
    share_url: `${base}${packet.share_path}`,
    workspace_url: `${base}${packet.workspace_path}`,
    print_url: `${base}${packet.print_path}`,
    manifest_url: `${base}/api/packets/${packet.id}/manifest.json`,
  };
}

function present(req, detail) {
  if (!detail) return null;
  return { ...detail, packet: packetLinks(req, detail.packet) };
}

function assertWebhookUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new HttpError(400, 'Enter a full http or https webhook URL.');
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new HttpError(400, 'Webhook URL must start with http:// or https://.');
  }
  const host = url.hostname.toLowerCase();
  if (host === '169.254.169.254' || host === 'metadata.google.internal' || host.endsWith('.metadata.google.internal')) {
    throw new HttpError(400, 'That webhook host is not allowed.');
  }
  return url;
}

function secretsMatch(expected, got) {
  const a = Buffer.from(String(expected));
  const b = Buffer.from(String(got || ''));
  if (a.length !== b.length || a.length === 0) return false;
  return timingSafeEqual(a, b);
}

async function deliverOutbound(db, payload, { force = false } = {}) {
  const urlValue = getSetting(db, 'outbound_url', '').trim();
  const enabled = getSetting(db, 'outbound_enabled', '0') === '1';
  if (!urlValue || (!enabled && !force)) return { skipped: true };
  const url = assertWebhookUrl(urlValue);
  let status = 0;
  let detail = '';
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'user-agent': 'ClaimPacket/0.1' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
      redirect: 'error',
    });
    status = response.status;
    detail = `${url.host} responded ${status}`;
    recordWebhook(db, {
      direction: 'outbound',
      event_type: payload.event,
      packet_id: payload.packet?.id || null,
      status: status >= 200 && status < 300 ? 'delivered' : 'rejected',
      detail,
      payload,
    });
    return { skipped: false, ok: status >= 200 && status < 300, status, detail };
  } catch (error) {
    detail = `${url.host} ${error.name === 'TimeoutError' ? 'timed out' : 'could not be reached'}`;
    recordWebhook(db, {
      direction: 'outbound',
      event_type: payload.event,
      packet_id: payload.packet?.id || null,
      status: 'error',
      detail,
      payload: { event: payload.event },
    });
    return { skipped: false, ok: false, status, detail };
  }
}

function milestonePayload(req, packet, previous, event) {
  return {
    event,
    sent_at: new Date().toISOString(),
    previous_milestone: previous,
    previous_milestone_label: previous ? milestoneLabel(previous) : '',
    packet: {
      id: packet.id,
      short_id: packet.short_id,
      address: packet.address,
      city: packet.city,
      state: packet.state,
      postal: packet.postal,
      homeowner_name: packet.homeowner_name,
      milestone: packet.milestone,
      milestone_label: packet.milestone_label,
      carrier_response: packet.carrier_response,
      carrier_response_label: packet.carrier_response_label,
      date_of_loss: packet.date_of_loss,
      is_sample: packet.is_sample,
      share_url: `${publicBase(req)}${packet.share_path}`,
      drop_address: packet.drop_address,
    },
  };
}

function loadReadable(db, req, idOrShort) {
  const actor = actorFrom(req);
  const row = getPacketRow(db, idOrShort);
  if (!row) throw new HttpError(404, 'Packet not found.');
  if (!canReadPacket(actor.role, row.id, db)) {
    throw new HttpError(
      403,
      'This packet is not open to this role. A professional sees a packet only after the homeowner grants that role read-only access.'
    );
  }
  return { actor, row };
}

function assertAppraiserReady(db, actor, packetId) {
  if (actor.role === 'appraiser' && !appraiserUnlocked(db, packetId)) {
    throw new HttpError(403, 'Confirm the disinterested attestation before uploading or changing the milestone.');
  }
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir()),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase().slice(0, 10);
    cb(null, `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 20 * 1024 * 1024, files: 1 },
});

function wrap(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

export function createApp(db) {
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', req.get('origin') || '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-ClaimPacket-Role, X-ClaimPacket-Actor, X-ClaimPacket-Webhook-Secret');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, OPTIONS');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (req, res) => {
    res.json({ ok: true, service: 'claimpacket', states: STATE_IDS });
  });

  app.get('/api/meta', (req, res) => {
    res.json({
      product_line: PRODUCT_LINE,
      hard_rule: HARD_RULE,
      attestation: ATTESTATION,
      disclaimer: PACKET_DISCLAIMER,
      states: STATES,
      roles: ROLES,
      milestones: MILESTONES,
      carrier_responses: CARRIER_RESPONSES,
      checklist: CHECKLIST,
      check_status: CHECK_STATUS,
      photo_tags: PHOTO_TAGS,
      doc_kinds: DOC_KINDS,
      role_doc_kinds: ROLE_DOC_KINDS,
      field_doc_kinds: FIELD_DOC_KINDS,
      insurance_doc_kinds: INSURANCE_DOC_KINDS,
      homeowner_upload_kinds: HOMEOWNER_UPLOAD_KINDS,
      correspondence_channels: CORRESPONDENCE_CHANNELS,
      correspondence_directions: CORRESPONDENCE_DIRECTIONS,
      scope_flags: SCOPE_FLAGS,
      comparison_disclaimer: COMPARISON_DISCLAIMER,
      itel_availability: ITEL_AVAILABILITY,
      shingle_exposures: SHINGLE_EXPOSURES,
      shingle_lengths: SHINGLE_LENGTHS,
      shingle_types: SHINGLE_TYPES,
      materials_note: MATERIALS_NOTE,
    });
  });

  app.get('/api/packets', wrap(async (req, res) => {
    const actor = actorFrom(req);
    const state = req.query.state ? requireState(req.query.state) : '';
    const milestone = clean(req.query.milestone, 40);
    if (milestone && !MILESTONES.some((m) => m.id === milestone)) throw new HttpError(400, 'Unknown milestone.');
    const result = listPackets(db, {
      role: actor.role,
      q: clean(req.query.q, 120),
      state,
      milestone,
    });
    res.json({
      ...result,
      packets: result.packets.map((packet) => packetLinks(req, packet)),
    });
  }));

  app.post('/api/packets', wrap(async (req, res) => {
    const actor = actorFrom(req);
    if (actor.role !== 'contractor') {
      throw new HttpError(403, 'Only the contractor workspace creates a property packet.');
    }
    const fields = readPacketFields(req.body || {});
    const detail = createPacket(db, fields, actor);
    res.status(201).json(present(req, detail));
  }));

  app.get('/api/lookup', wrap(async (req, res) => {
    const actor = actorFrom(req);
    if (actor.role !== 'contractor') {
      throw new HttpError(403, 'Address lookup is part of the contractor workspace.');
    }
    const packets = lookupPackets(db, clean(req.query.address || req.query.q, 240)).map((packet) => packetLinks(req, packet));
    res.json({ packets });
  }));

  app.get('/api/packets/:id/manifest.json', wrap(async (req, res) => {
    const { row } = loadReadable(db, req, req.params.id);
    const body = manifest(db, row.id);
    body.packet = packetLinks(req, body.packet);
    if (req.query.download === '1') {
      res.setHeader('Content-Disposition', `attachment; filename="claimpacket-${body.packet.short_id}.json"`);
    }
    res.json(body);
  }));

  app.get('/api/packets/:id', wrap(async (req, res) => {
    const { row } = loadReadable(db, req, req.params.id);
    res.json(present(req, packetDetail(db, row.id)));
  }));

  app.patch('/api/packets/:id', wrap(async (req, res) => {
    const { actor, row } = loadReadable(db, req, req.params.id);
    if (actor.role !== 'contractor') throw new HttpError(403, 'Only the contractor workspace edits packet facts.');
    const fields = readPacketFields({ ...row, ...req.body, state: row.state });
    res.json(present(req, updatePacket(db, row.id, fields, actor)));
  }));

  app.post('/api/packets/:id/milestone', wrap(async (req, res) => {
    const { actor, row } = loadReadable(db, req, req.params.id);
    const milestone = clean(req.body?.milestone, 40);
    const note = cleanMultiline(req.body?.note, 1000);
    if (!MILESTONES.some((m) => m.id === milestone)) throw new HttpError(400, 'Unknown milestone.');
    assertMilestoneChange(actor, row.milestone, milestone);
    assertAppraiserReady(db, actor, row.id);
    const result = setMilestone(db, row.id, milestone, actor, note);
    const delivery = await deliverOutbound(
      db,
      milestonePayload(req, packetLinks(req, result.packet), result.previous, 'packet.milestone_changed')
    );
    res.json({ ...present(req, packetDetail(db, row.id)), outbound: delivery });
  }));

  app.post('/api/packets/:id/sent-to-insurer', wrap(async (req, res) => {
    const { actor, row } = loadReadable(db, req, req.params.id);
    if (actor.role !== 'homeowner') {
      throw new HttpError(403, 'Only the homeowner marks a packet as sent to the insurer.');
    }
    const readiness = packetDetail(db, row.id)?.packet;
    if (!row.sent_to_insurer_at && !readiness?.checklist_complete) {
      throw new HttpError(409, 'The contractor checklist is not complete yet.');
    }
    const claim = clean(req.body?.claim_number, 80);
    const result = markSentToInsurer(db, row.id, { role: 'homeowner', name: actor.name || row.homeowner_name }, claim);
    let outbound = { skipped: true };
    if (!result.already_sent && result.detail.packet.milestone !== row.milestone) {
      outbound = await deliverOutbound(
        db,
        milestonePayload(req, packetLinks(req, result.detail.packet), result.previous, 'packet.milestone_changed')
      );
    }
    res.json({ ...present(req, result.detail), already_sent: result.already_sent, outbound });
  }));

  app.post('/api/packets/:id/notes', wrap(async (req, res) => {
    const { actor, row } = loadReadable(db, req, req.params.id);
    if (!['contractor', 'homeowner', ...PRO_ROLES].includes(actor.role)) {
      throw new HttpError(403, 'This role cannot add a note.');
    }
    if (PRO_ROLES.includes(actor.role) && !canReadPacket(actor.role, row.id, db)) {
      throw new HttpError(403, 'Access has not been granted.');
    }
    assertAppraiserReady(db, actor, row.id);
    const note = cleanMultiline(req.body?.note, 2000);
    if (note.length < 2) throw new HttpError(400, 'Write a short note first.');
    res.json(present(req, addNote(db, row.id, note, actor)));
  }));

  app.put('/api/packets/:id/checklist/:key', wrap(async (req, res) => {
    const { actor, row } = loadReadable(db, req, req.params.id);
    if (actor.role !== 'contractor') {
      throw new HttpError(403, 'The inspection checklist is filled in by the contractor.');
    }
    const key = clean(req.params.key, 40);
    if (!CHECKLIST.some((item) => item.key === key)) throw new HttpError(404, 'Checklist section not found.');
    const status = clean(req.body?.status, 20);
    if (!CHECK_STATUS.some((item) => item.id === status)) throw new HttpError(400, 'Unknown checklist status.');
    const notes = cleanMultiline(req.body?.notes, 4000);
    res.json(present(req, updateChecklist(db, row.id, key, status, notes, actor)));
  }));

  app.post('/api/packets/:id/photos', upload.single('file'), wrap(async (req, res) => {
    const { actor, row } = loadReadable(db, req, req.params.id);
    if (actor.role !== 'contractor') throw new HttpError(403, 'Field photos are added from the contractor workspace.');
    if (!req.file) throw new HttpError(400, 'Choose a photo to upload.');
    const ext = path.extname(req.file.originalname || req.file.filename).toLowerCase();
    if (!IMAGE_EXT.has(ext)) {
      fs.unlink(req.file.path, () => {});
      throw new HttpError(400, 'Photos must be JPG, PNG, WEBP, or GIF.');
    }
    const tag = clean(req.body?.tag, 40);
    if (!PHOTO_TAGS.some((item) => item.id === tag)) {
      fs.unlink(req.file.path, () => {});
      throw new HttpError(400, 'Choose a photo tag.');
    }
    const detail = addPhoto(
      db,
      row.id,
      { stored_name: req.file.filename, original_name: path.basename(req.file.originalname || req.file.filename).slice(0, 180) },
      { tag, item_key: CHECKLIST.some((item) => item.key === tag) ? tag : null, caption: clean(req.body?.caption, 240) },
      actor
    );
    res.status(201).json(present(req, detail));
  }));

  app.post('/api/packets/:id/documents', upload.single('file'), wrap(async (req, res) => {
    const { actor, row } = loadReadable(db, req, req.params.id);
    const allowed = ROLE_DOC_KINDS[actor.role];
    if (!allowed) throw new HttpError(403, 'This role does not upload files on a packet.');
    if (PRO_ROLES.includes(actor.role)) assertAppraiserReady(db, actor, row.id);
    if (!req.file) throw new HttpError(400, 'Choose a file to upload.');
    const ext = path.extname(req.file.originalname || '').toLowerCase();
    const kind = clean(req.body?.kind, 40);
    if (!allowed.includes(kind)) {
      fs.unlink(req.file.path, () => {});
      throw new HttpError(400, 'That file type is not available for this role.');
    }
    if (!DOC_EXT.has(ext)) {
      fs.unlink(req.file.path, () => {});
      throw new HttpError(400, 'Upload a PDF, ESX, image, spreadsheet, or text file.');
    }
    const original = path.basename(req.file.originalname || req.file.filename).slice(0, 180);
    let detail = addDocument(db, row.id, { stored_name: req.file.filename, original_name: original }, kind, actor);
    if (ext === '.pdf' && EXTRACTABLE_KINDS.has(kind)) {
      try {
        const text = await extractPdfText(fs.readFileSync(req.file.path));
        const parsed = parseByKind(kind, text);
        const applied = applyParsed(readComparison(db, row.id), kind, parsed, original);
        if (applied.changed) {
          detail = saveComparison(db, row.id, applied.comparison, actor, {
            reason: `Figures auto-pulled from ${original}.`,
          });
        }
      } catch (error) {
        console.error('PDF text extraction failed', error instanceof Error ? error.message : error);
      }
    }
    res.status(201).json(present(req, detail));
  }));

  app.post('/api/packets/:id/correspondence', wrap(async (req, res) => {
    const { actor, row } = loadReadable(db, req, req.params.id);
    if (!RECORD_ROLES.has(actor.role)) {
      throw new HttpError(403, 'Correspondence is logged from the contractor, homeowner, or public adjuster workspace.');
    }
    if (PRO_ROLES.includes(actor.role)) assertAppraiserReady(db, actor, row.id);
    const occurred = requireDate(req.body?.occurred_on, 'Correspondence date');
    const channel = clean(req.body?.channel, 20);
    if (!CORRESPONDENCE_CHANNELS.some((item) => item.id === channel)) throw new HttpError(400, 'Choose Email, Letter, Portal, or Phone.');
    const direction = clean(req.body?.direction, 40);
    if (!CORRESPONDENCE_DIRECTIONS.some((item) => item.id === direction)) throw new HttpError(400, 'Choose who sent the message.');
    const sender = clean(req.body?.sender, 120);
    const subject = clean(req.body?.subject, 180);
    const body = cleanMultiline(req.body?.body, 8000);
    if (!sender || !subject || !body) throw new HttpError(400, 'Enter the sender, subject, and message.');
    const detail = addCorrespondence(db, row.id, { occurred_on: occurred, channel, direction, sender, subject, body }, actor);
    res.status(201).json(present(req, detail));
  }));

  app.put('/api/packets/:id/comparison', wrap(async (req, res) => {
    const { actor, row } = loadReadable(db, req, req.params.id);
    if (actor.role === 'homeowner') {
      throw new HttpError(403, 'Comparison figures are read-only on the homeowner packet.');
    }
    if (!RECORD_ROLES.has(actor.role)) {
      throw new HttpError(403, 'Comparison figures are edited from the contractor or public adjuster workspace.');
    }
    if (PRO_ROLES.includes(actor.role)) assertAppraiserReady(db, actor, row.id);
    const detail = saveComparison(db, row.id, req.body || {}, actor, { reason: 'Comparison figures updated.' });
    res.json(present(req, detail));
  }));

  app.put('/api/packets/:id/materials', wrap(async (req, res) => {
    const { actor, row } = loadReadable(db, req, req.params.id);
    if (actor.role !== 'contractor') {
      throw new HttpError(403, 'Shingle measurements and ITEL fields are recorded on the contractor inspection.');
    }
    const body = req.body || {};
    const availability = clean(body.itel_availability, 40);
    const detail = saveMaterials(
      db,
      row.id,
      {
        itel_report_number: clean(body.itel_report_number, 80),
        itel_product: clean(body.itel_product, 180),
        itel_availability: availability,
        shingle_exposure: clean(body.shingle_exposure, 40),
        shingle_length: clean(body.shingle_length, 40),
        shingle_type: clean(body.shingle_type, 120),
        suggested_product: clean(body.suggested_product, 180),
        suggested_exposure: clean(body.suggested_exposure, 40),
        suggested_length: clean(body.suggested_length, 40),
      },
      actor
    );
    res.json(present(req, detail));
  }));

  app.get('/api/files/:kind/:fileId', wrap(async (req, res) => {
    const actor = actorFrom(req);
    const kind = req.params.kind;
    const record = kind === 'photos' ? getPhoto(db, req.params.fileId) : kind === 'documents' ? getDocument(db, req.params.fileId) : null;
    if (!record) throw new HttpError(404, 'File not found.');
    if (!canReadPacket(actor.role, record.packet_id, db)) {
      throw new HttpError(403, 'This file follows the packet. Access has not been granted to this role.');
    }
    const base = path.basename(record.stored_name);
    const rootDir = path.resolve(uploadDir());
    const full = path.resolve(rootDir, base);
    if (!full.startsWith(`${rootDir}${path.sep}`) || !fs.existsSync(full)) throw new HttpError(404, 'File not found on disk.');
    const ext = path.extname(base).toLowerCase();
    const types = {
      '.pdf': 'application/pdf',
      '.svg': 'image/svg+xml',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.webp': 'image/webp',
      '.gif': 'image/gif',
      '.txt': 'text/plain; charset=utf-8',
      '.csv': 'text/csv; charset=utf-8',
      '.esx': 'application/octet-stream',
    };
    res.setHeader('Content-Type', types[ext] || 'application/octet-stream');
    res.setHeader('Content-Security-Policy', "default-src 'none'");
    const downloadName = String(record.original_name || base).replace(/[^\w.\- ()]/g, '_').slice(0, 140) || 'file';
    res.setHeader('Content-Disposition', `${IMAGE_EXT.has(ext) || ext === '.svg' || ext === '.pdf' ? 'inline' : 'attachment'}; filename="${downloadName.replace(/"/g, '')}"`);
    res.sendFile(full);
  }));

  app.get('/api/guide', wrap(async (req, res) => {
    const state = requireState(req.query.state);
    res.json(guideFor(state));
  }));

  app.get('/api/directory', wrap(async (req, res) => {
    const state = requireState(req.query.state);
    res.json(listDirectory(db, state));
  }));

  app.post('/api/packets/:id/access', wrap(async (req, res) => {
    const { actor, row } = loadReadable(db, req, req.params.id);
    if (actor.role !== 'homeowner') {
      throw new HttpError(403, 'Only the homeowner can grant access to a packet. Contractors do not send a claim to a professional.');
    }
    const spec = resolveGrant(db, row, req.body || {});
    const result = grantAccess(db, row.id, spec);
    const packet = result.detail.packet;
    let outbound = { skipped: true };
    if (!result.already_granted && packet.milestone !== row.milestone) {
      outbound = await deliverOutbound(
        db,
        milestonePayload(req, packetLinks(req, packet), row.milestone, 'packet.milestone_changed')
      );
    }
    res.status(result.already_granted ? 200 : 201).json({
      ...present(req, result.detail),
      already_granted: result.already_granted,
      outbound,
    });
  }));

  app.post('/api/packets/:id/attest', wrap(async (req, res) => {
    const { actor, row } = loadReadable(db, req, req.params.id);
    if (actor.role !== 'appraiser') {
      throw new HttpError(403, 'Only an independent appraiser records this attestation.');
    }
    if (req.body?.accepted !== true) {
      throw new HttpError(400, 'Check the attestation before accepting access.');
    }
    const authorizationId = clean(req.body?.authorization_id, 80);
    const result = attest(db, row.id, authorizationId, { ...actor, attestation: ATTESTATION });
    if (!result) throw new HttpError(404, 'That appraiser access grant was not found on this packet.');
    res.json(present(req, result.detail));
  }));

  app.get('/api/bridge', wrap(async (req, res) => {
    const actor = actorFrom(req);
    if (actor.role !== 'contractor') {
      throw new HttpError(403, 'The CRM bridge belongs to the contractor workspace.');
    }
    res.json(bridgeView(db, req));
  }));

  app.put('/api/bridge', wrap(async (req, res) => {
    const actor = actorFrom(req);
    if (actor.role !== 'contractor') throw new HttpError(403, 'Only the contractor workspace edits the CRM bridge.');
    const urlValue = clean(req.body?.outbound_url, 500);
    if (urlValue) assertWebhookUrl(urlValue);
    const enabled = req.body?.outbound_enabled === true || req.body?.outbound_enabled === '1';
    if (enabled && !urlValue) throw new HttpError(400, 'Add a webhook URL before turning on outbound updates.');
    setSetting(db, 'outbound_url', urlValue);
    setSetting(db, 'outbound_enabled', enabled ? '1' : '0');
    const secret = clean(req.body?.inbound_secret, 120);
    if (req.body && Object.prototype.hasOwnProperty.call(req.body, 'inbound_secret')) {
      setSetting(db, 'inbound_secret', secret);
    }
    res.json(bridgeView(db, req));
  }));

  app.post('/api/bridge/test', wrap(async (req, res) => {
    const actor = actorFrom(req);
    if (actor.role !== 'contractor') throw new HttpError(403, 'Only the contractor workspace can send a webhook test.');
    const urlValue = getSetting(db, 'outbound_url', '').trim();
    if (!urlValue) throw new HttpError(400, 'Save an outbound webhook URL first.');
    const delivery = await deliverOutbound(
      db,
      {
        event: 'webhook.test',
        sent_at: new Date().toISOString(),
        message: 'ClaimPacket outbound webhook test. No claim was created.',
        packet: {
          id: 'test',
          short_id: 'sample',
          is_sample: true,
          milestone: 'inspection',
          milestone_label: 'Inspection',
          address: 'Sample address only',
          state: 'TX',
        },
      },
      { force: true }
    );
    res.json({ ...bridgeView(db, req), outbound: delivery });
  }));

  app.post('/api/webhooks/crm/packet', wrap(async (req, res) => {
    const secret = getSetting(db, 'inbound_secret', '');
    if (secret) {
      const got = req.get('x-claimpacket-webhook-secret') || '';
      if (!secretsMatch(secret, got)) {
        recordWebhook(db, {
          direction: 'inbound',
          event_type: 'crm.packet',
          status: 'rejected',
          detail: 'Webhook secret did not match.',
          payload: { redacted: true },
        });
        throw new HttpError(401, 'Webhook secret did not match.');
      }
    }
    const body = req.body || {};
    try {
      const fields = readPacketFields({
        address: body.address || body.property_address || body.street,
        city: body.city,
        state: body.state,
        postal: body.postal || body.zip,
        homeowner_name: body.homeowner_name || body.homeowner,
        homeowner_email: body.homeowner_email || body.email,
        homeowner_phone: body.homeowner_phone || body.phone,
        date_of_loss: body.date_of_loss || body.loss_date,
        carrier_name: body.carrier_name || body.carrier,
        carrier_response: body.carrier_response || body.carrier_status || 'pending',
        measurement_notes: body.measurement_notes || '',
      });
      const crmSource = clean(body.crm_source || body.source || 'crm', 80) || 'crm';
      const crmJob = clean(body.crm_job_id || body.job_id || body.external_id || '', 80);
      if (crmJob) {
        const existing = findByCrm(db, crmSource, crmJob);
        if (existing) {
          recordWebhook(db, {
            direction: 'inbound',
            event_type: 'crm.packet',
            packet_id: existing.id,
            status: 'duplicate',
            detail: `${crmSource} ${crmJob} already had a packet.`,
            payload: { crm_source: crmSource, crm_job_id: crmJob },
          });
          return res.json({ ok: true, created: false, ...linkBody(req, existing) });
        }
      }
      const detail = createPacket(
        db,
        { ...fields, crm_source: crmJob ? crmSource : null, crm_job_id: crmJob || null },
        { role: 'system', name: `Inbound webhook (${crmSource})` }
      );
      recordWebhook(db, {
        direction: 'inbound',
        event_type: 'crm.packet',
        packet_id: detail.packet.id,
        status: 'created',
        detail: `Packet ${detail.packet.short_id} created.`,
        payload: { crm_source: crmSource, crm_job_id: crmJob, state: fields.state, city: fields.city },
      });
      res.status(201).json({ ok: true, created: true, ...linkBody(req, detail.packet) });
    } catch (error) {
      if (error instanceof HttpError) {
        recordWebhook(db, {
          direction: 'inbound',
          event_type: 'crm.packet',
          status: 'rejected',
          detail: error.message,
          payload: { state: body.state, city: body.city },
        });
      }
      throw error;
    }
  }));

  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'Not found.' });
  });

  const dist = path.join(root, 'dist');
  if (fs.existsSync(path.join(dist, 'index.html'))) {
    app.use(express.static(dist, { index: false, fallthrough: true }));
    app.get(/^(?!\/api\/).*/, (req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      res.sendFile(path.join(dist, 'index.html'));
    });
  }

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof multer.MulterError) {
      return res.status(400).json({ error: 'That file is too large. The limit is 20 MB.' });
    }
    const status = error.status || 500;
    if (status >= 500) console.error(error);
    res.status(status).json({
      error: status >= 500 ? 'Something went wrong on the server.' : error.message,
      ...(error.extra || {}),
    });
  });

  return app;
}

function linkBody(req, packet) {
  const linked = packetLinks(req, packet);
  return {
    packet_id: linked.id,
    short_id: linked.short_id,
    milestone: linked.milestone,
    milestone_label: linked.milestone_label,
    share_path: linked.share_path,
    share_url: linked.share_url,
    drop_address: linked.drop_address,
    manifest_url: linked.manifest_url,
  };
}

function bridgeView(db, req) {
  const base = publicBase(req);
  return {
    inbound_path: '/api/webhooks/crm/packet',
    inbound_url: `${base}/api/webhooks/crm/packet`,
    inbound_secret: getSetting(db, 'inbound_secret', ''),
    outbound_url: getSetting(db, 'outbound_url', ''),
    outbound_enabled: getSetting(db, 'outbound_enabled', '0') === '1',
    events: listWebhookEvents(db),
    product_line: PRODUCT_LINE,
  };
}

function readPacketFields(body) {
  const address = clean(body.address, 180);
  const city = clean(body.city, 80);
  const homeowner = clean(body.homeowner_name, 120);
  if (!address) throw new HttpError(400, 'Property address is required.');
  if (!city) throw new HttpError(400, 'City is required.');
  if (!homeowner) throw new HttpError(400, 'Homeowner name is required.');
  const state = body.state ? requireState(body.state) : undefined;
  if (!state) throw new HttpError(400, 'State must be TX, FL, MS, LA, or AL.');
  const response = normalizeResponse(body.carrier_response);
  if (!response) throw new HttpError(400, 'Carrier response must be Pending, Partial Payment, or Full Denial.');
  return {
    address,
    city,
    state,
    postal: clean(body.postal, 12),
    homeowner_name: homeowner,
    homeowner_email: optionalEmail(body.homeowner_email),
    homeowner_phone: clean(body.homeowner_phone, 40),
    date_of_loss: requireDate(body.date_of_loss),
    carrier_name: clean(body.carrier_name, 120),
    carrier_response: response,
    measurement_notes: cleanMultiline(body.measurement_notes, 4000),
  };
}

function assertMilestoneChange(actor, from, to) {
  if (from === to) throw new HttpError(400, 'The packet is already at that milestone.');
  if (actor.role === 'contractor') {
    if (!['inspection', 'packet_ready'].includes(to) || !['inspection', 'packet_ready'].includes(from)) {
      throw new HttpError(
        403,
        'Contractors record Inspection and Homeowner Packet Ready. Later milestones move when the homeowner grants access or a professional updates the file.'
      );
    }
    return;
  }
  if (PRO_ROLES.includes(actor.role)) {
    if (!['in_review', 'resolved'].includes(to)) {
      throw new HttpError(403, 'A professional can mark the packet In Review or Resolved.');
    }
    if (!['pro_authorized', 'in_review', 'resolved'].includes(from)) {
      throw new HttpError(403, 'The homeowner has not authorized a professional on this packet yet.');
    }
    return;
  }
  throw new HttpError(403, 'The homeowner does not set the milestone directly. Granting access records Pro Authorized.');
}

function resolveGrant(db, packet, body) {
  const guide = guideFor(packet.state);
  if (body.professional_id) {
    const pro = getProfessional(db, clean(body.professional_id, 80));
    if (!pro) throw new HttpError(404, 'That directory listing was not found.');
    if (pro.state !== packet.state) {
      throw new HttpError(400, `This listing is in ${stateName(pro.state)}. The directory for this packet is limited to ${stateName(packet.state)}.`);
    }
    if (pro.role === 'public_adjuster' && guide.pa_hidden) {
      throw new HttpError(400, guide.alabama_note);
    }
    return {
      role: pro.role,
      professional_id: pro.id,
      display_name: `${pro.firm} · ${pro.contact_name}`,
    };
  }
  const role = clean(body.role, 40);
  if (!PRO_ROLES.includes(role)) throw new HttpError(400, 'Choose a public adjuster, independent appraiser, or property attorney.');
  if (role === 'public_adjuster' && guide.pa_hidden) throw new HttpError(400, guide.alabama_note);
  const email = optionalEmail(body.email || body.invited_email);
  if (!email) throw new HttpError(400, 'Enter the email of the person you want to invite.');
  const invitedName = clean(body.name || body.invited_name, 120);
  return {
    role,
    invited_email: email,
    invited_name: invitedName,
    display_name: invitedName ? `${invitedName} <${email}>` : email,
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const db = openDb();
  const server = createApp(db).listen(PORT, '0.0.0.0', () => {
    console.log(`ClaimPacket listening on http://0.0.0.0:${PORT}`);
  });
  server.on('error', (error) => {
    console.error(error);
    process.exit(1);
  });
}
