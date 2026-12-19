import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { actorLabel, copyText, formatDay, formatWhen } from '../format.js';
import { useMeta, useRoute, useSession } from '../session.jsx';
import { CopyLine, ErrorNote, Modal, ProgressTimeline } from '../ui.jsx';
import { CompactFileList, ComparisonCard, ComparisonEditor, CorrespondenceDesk, CorrespondenceList, DocumentGroups, HomeownerComparison, InsuranceDesk, MaterialsCard, PhotoFolder } from './Records.jsx';

const TABS = {
  contractor: [
    ['overview', 'Overview'],
    ['checklist', 'Inspection'],
    ['files', 'Files'],
    ['letters', 'Letters'],
  ],
  homeowner: [],
  pro: [
    ['overview', 'Overview'],
    ['checklist', 'Inspection'],
    ['files', 'Files'],
    ['letters', 'Letters'],
  ],
};

export function PacketPage({ id, homeownerView, reportView = false }) {
  const { session } = useSession();
  const meta = useMeta();
  const { go } = useRoute();
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('');
  const [banner, setBanner] = useState('');

  const previewHomeowner = !!homeownerView && (session.role === 'homeowner' || session.role === 'contractor');
  const presentation = session.role === 'homeowner' || previewHomeowner ? 'homeowner' : session.role === 'contractor' ? 'contractor' : 'pro';

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError('');
    api(`/api/packets/${id}`, { session }).then(
      (result) => {
        if (!live) return;
        setDetail(result);
        setLoading(false);
      },
      (err) => {
        if (!live) return;
        setDetail(null);
        setError(err.message);
        setLoading(false);
      }
    );
    return () => {
      live = false;
    };
  }, [id, session.role, session.actor]);

  const tabs = TABS[presentation];
  const active = tabs.some(([key]) => key === tab) ? tab : tabs[0]?.[0] || '';

  async function reloadFrom(result, message) {
    setDetail(result);
    setBanner(message || '');
  }

  if (loading) return <p className="muted">Opening packet…</p>;
  if (error) {
    return (
      <section className="empty">
        <h1>This packet is not in this workspace</h1>
        <p>{error}</p>
        <button className="btn btn-primary" type="button" onClick={() => go('/')}>
          Back to packets
        </button>
      </section>
    );
  }

  const { packet } = detail;
  const homeownerSession =
    presentation === 'homeowner'
      ? {
          ...session,
          role: 'homeowner',
          actor: session.role === 'homeowner' && session.actor ? session.actor : packet.homeowner_name,
        }
      : session;

  if (presentation === 'homeowner') {
    return (
      <article className="packet">
        {banner ? (
          <p className="status-ok" role="status">
            {banner}
          </p>
        ) : null}
        <HomeownerView detail={detail} meta={meta} session={homeownerSession} onSaved={reloadFrom} reportView={reportView} />
      </article>
    );
  }

  return (
    <article className="packet">
      {banner ? (
        <p className="status-ok" role="status">
          {banner}
        </p>
      ) : null}
      <div className="ho-page">
        <header className="ho-top">
          <h1>{packet.address}</h1>
          <p className="ho-sub">
            {packet.claim_number ? `Claim ${packet.claim_number}` : 'Claim number not added'}
            {packet.carrier_name ? ` · ${packet.carrier_name}` : ''}
          </p>
          <span className="ho-status">{packet.milestone_label}</span>
        </header>
        <nav className="ho-tabs" role="tablist" aria-label="Packet sections">
          {tabs.map(([key, label]) => (
            <button key={key} type="button" role="tab" aria-selected={active === key} className={active === key ? 'on' : ''} onClick={() => setTab(key)}>
              {label}
            </button>
          ))}
        </nav>
        {active === 'overview' && presentation === 'contractor' ? (
          <>
            <ContractorHero detail={detail} onInspect={() => setTab('checklist')} onSaved={reloadFrom} />
            <ContractorOverview detail={detail} session={session} meta={meta} onSaved={reloadFrom} />
          </>
        ) : null}
        {active === 'overview' && presentation === 'pro' ? (
          <>
            <ProHero detail={detail} role={session.role} onInspect={() => setTab('checklist')} onLetters={() => setTab('letters')} />
            <ProWork detail={detail} session={session} meta={meta} onSaved={reloadFrom} />
            <ComparisonCard detail={detail} meta={meta} />
            <AccessList detail={detail} />
            <details className="fold">
              <summary>Activity</summary>
              <ActivityList detail={detail} meta={meta} plain />
            </details>
          </>
        ) : null}
        {active === 'checklist' && presentation === 'contractor' ? <ChecklistEditor detail={detail} session={session} meta={meta} onSaved={reloadFrom} /> : null}
        {active === 'checklist' && presentation === 'pro' ? <ProInspection detail={detail} meta={meta} /> : null}
        {active === 'files' && presentation === 'contractor' ? (
          <FileDesk detail={detail} session={session} meta={meta} role="contractor" onSaved={reloadFrom} />
        ) : null}
        {active === 'files' && presentation === 'pro' ? (
          <div className="stack">
            <PhotoFolder photos={detail.photos} />
            <DocumentList title="Documents" documents={detail.documents} meta={meta} grouped showMeta />
          </div>
        ) : null}
        {active === 'letters' && presentation === 'contractor' ? <CorrespondenceDesk detail={detail} session={session} meta={meta} onSaved={reloadFrom} /> : null}
        {active === 'letters' && presentation === 'pro' ? (
          session.role === 'public_adjuster' ? (
            <CorrespondenceDesk detail={detail} session={session} meta={meta} onSaved={reloadFrom} />
          ) : (
            <section className="section">
              <h2>Correspondence</h2>
              <CorrespondenceList entries={detail.correspondence} />
            </section>
          )
        ) : null}
        <nav className="ho-bottom" aria-label="Packet sections">
          {tabs.map(([key, label]) => (
            <button key={key} type="button" className={active === key ? 'on' : ''} onClick={() => setTab(key)}>
              <TabIcon name={key} />
              {label}
            </button>
          ))}
        </nav>
      </div>
    </article>
  );
}

function checklistLine(packet) {
  if (packet.checklist_complete) return 'Checklist complete — Send Report to Adjuster is unlocked for the homeowner';
  const left = packet.checklist_left ?? 0;
  return `${left} item${left === 1 ? '' : 's'} left before homeowner can send report`;
}

function ContractorHero({ detail, onInspect, onSaved }) {
  const packet = detail.packet;
  const complete = Boolean(packet.checklist_complete);
  const [copied, setCopied] = useState(false);

  async function share() {
    const ok = await copyText(packet.share_url || `${window.location.origin}/h/${packet.short_id}`);
    setCopied(ok);
    if (ok) onSaved(detail, 'Homeowner link copied.');
  }

  return (
    <section className={complete ? 'ho-hero' : 'ho-hero preparing'}>
      <span className="ho-hero-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.8">
          <path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1z" />
        </svg>
      </span>
      <h2>{complete ? 'Packet Ready for Homeowner' : `${packet.checklist_done || 0} of ${packet.checklist_total || 0} Items Complete`}</h2>
      <p>{complete ? 'The inspection checklist is complete. The homeowner can send the report.' : 'Finish the inspection checklist before the homeowner can send the report.'}</p>
      <button className="ho-hero-btn" type="button" onClick={complete ? share : onInspect}>
        {complete ? (copied ? 'Homeowner link copied' : 'Share Homeowner Link') : 'Go to Inspection'}
      </button>
    </section>
  );
}

function gapCallout(detail) {
  const gap = detail.deltas?.rcv_carrier_vs_contractor;
  const money =
    gap == null
      ? ''
      : `${gap < 0 ? '−' : gap > 0 ? '+' : ''}${Math.abs(gap).toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })} gap`;
  const mismatch = detail.materials?.shingle_comparison?.mismatch ? 'ITEL mismatch' : '';
  return [money, mismatch].filter(Boolean).join(' · ') || 'Comparison figures are on this packet.';
}

function ProHero({ detail, role, onInspect, onLetters }) {
  const { go } = useRoute();
  const packet = detail.packet;
  const squares = detail.comparison?.measurement?.squares;
  const rcv = detail.comparison?.contractor?.rcv;
  const copy = {
    public_adjuster: {
      title: 'Claim Packet Ready for Review',
      line: gapCallout(detail),
      action: 'Review Findings & ITEL',
      onAction: onInspect,
    },
    appraiser: {
      title: 'Appraisal Packet Ready',
      line: `${squares != null ? `${squares} sq measured` : 'Squares not recorded'}${rcv != null ? ` · $${Number(rcv).toLocaleString('en-US')} contractor RCV` : ''}${detail.materials?.shingle_comparison?.mismatch ? ' · ITEL mismatch' : ''}`,
      action: 'Review Scope & Measurements',
      onAction: onInspect,
    },
    attorney: {
      title: 'Dispute Packet Ready',
      line: `${detail.correspondence?.length || 0} correspondence ${detail.correspondence?.length === 1 ? 'entry' : 'entries'} · ${packet.milestone_label}`,
      action: 'Review Packet & Correspondence',
      onAction: onLetters,
    },
  }[role] || {
    title: 'Claim Packet Ready for Review',
    line: gapCallout(detail),
    action: 'Review Findings & ITEL',
    onAction: onInspect,
  };

  return (
    <section className="ho-hero pro">
      <span className="ho-hero-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.8">
          <path d="M6 3h8l4 4v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zm7 1.5V8h3.5" />
        </svg>
      </span>
      <h2>{copy.title}</h2>
      <p>{copy.line}</p>
      <button className="ho-hero-btn" type="button" onClick={copy.onAction}>
        {copy.action}
      </button>
      <button className="ho-hero-link" type="button" onClick={() => go(packet.print_path)}>
        Export Packet PDF
      </button>
    </section>
  );
}

function ProInspection({ detail, meta }) {
  return (
    <div className="stack">
      <MaterialsCard detail={detail} meta={meta} />
      <section className="section">
        <h2>Inspection findings</h2>
        <p className="disclaimer micro">{detail.disclaimer}</p>
        {detail.packet.measurement_notes ? <p className="preserve">{detail.packet.measurement_notes}</p> : <p className="muted">No additional measurement notes have been transcribed.</p>}
      </section>
      {detail.checklist.map((item) => (
        <section key={item.key} className="section">
          <h2>{item.title}</h2>
          <p className={`status-pill status-${item.status}`}>{meta.check_status.find((status) => status.id === item.status)?.label}</p>
          {item.notes ? <p className="preserve">{item.notes}</p> : <p className="muted">No note.</p>}
        </section>
      ))}
    </div>
  );
}

function ContractorOverview({ detail, session, meta, onSaved }) {
  const { go } = useRoute();
  const { packet } = detail;
  const [form, setForm] = useState(() => ({
    address: packet.address,
    city: packet.city,
    postal: packet.postal,
    homeowner_name: packet.homeowner_name,
    homeowner_email: packet.homeowner_email,
    homeowner_phone: packet.homeowner_phone,
    date_of_loss: packet.date_of_loss,
    carrier_name: packet.carrier_name,
    carrier_response: packet.carrier_response,
    measurement_notes: packet.measurement_notes,
  }));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    setForm({
      address: packet.address,
      city: packet.city,
      postal: packet.postal,
      homeowner_name: packet.homeowner_name,
      homeowner_email: packet.homeowner_email,
      homeowner_phone: packet.homeowner_phone,
      date_of_loss: packet.date_of_loss,
      carrier_name: packet.carrier_name,
      carrier_response: packet.carrier_response,
      measurement_notes: packet.measurement_notes,
    });
  }, [packet.updated_at]);

  function set(key, value) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await api(`/api/packets/${packet.id}`, {
        method: 'PATCH',
        session,
        body: { ...form, state: packet.state },
      });
      onSaved(result, 'Facts saved.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function move(milestone) {
    setBusy(true);
    setError('');
    try {
      const result = await api(`/api/packets/${packet.id}/milestone`, { method: 'POST', session, body: { milestone } });
      onSaved(result, `Milestone is now ${result.packet.milestone_label}.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const [exportError, setExportError] = useState('');

  async function downloadManifest() {
    setExportError('');
    try {
      const manifest = await api(`/api/packets/${packet.id}/manifest.json?download=1`, { session });
      const blob = new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `claimpacket-${packet.short_id}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setExportError(err.message);
    }
  }

  return (
    <div className="stack">
      <p className="ho-status checklist-gate">{checklistLine(packet)}</p>
      <ProgressTimeline progress={packet.progress} compact />
      {packet.milestone === 'inspection' ? (
        <button className="btn btn-primary" type="button" disabled={busy} onClick={() => move('packet_ready')}>
          Mark homeowner packet ready
        </button>
      ) : null}
      {packet.milestone === 'packet_ready' ? (
        <button className="btn btn-ghost" type="button" disabled={busy} onClick={() => move('inspection')}>
          Return to inspection
        </button>
      ) : null}
      <ComparisonCard detail={detail} meta={meta} />
      <div className="actions">
        <button className="btn btn-ghost" type="button" onClick={() => setEditing((open) => !open)}>
          {editing ? 'Close figure editor' : 'Correct a figure'}
        </button>
      </div>
      {editing ? <ComparisonEditor detail={detail} session={session} meta={meta} onSaved={onSaved} /> : null}
      <details className="share-box">
        <summary>Share & CRM link</summary>
        <CopyLine label="Homeowner link" value={packet.share_url} />
        <CopyLine label="Drop-in address" value={packet.drop_address} />
        <p className="hint">Drop-in address is this packet’s CRM id. ClaimPacket does not host that mailbox.</p>
        <div className="actions">
          <button className="btn btn-ghost" type="button" onClick={() => go(packet.print_path)}>
            Print summary
          </button>
          <button className="btn btn-ghost" type="button" onClick={downloadManifest}>
            Download JSON
          </button>
        </div>
        <ErrorNote>{exportError}</ErrorNote>
      </details>
      <details className="fold">
        <summary>Edit packet facts</summary>
        <form className="stack" onSubmit={save}>
          <div className="form-grid">
            <label className="field">
              <span>Street address</span>
              <input value={form.address} onChange={(event) => set('address', event.target.value)} required />
            </label>
            <label className="field">
              <span>City</span>
              <input value={form.city} onChange={(event) => set('city', event.target.value)} required />
            </label>
            <label className="field">
              <span>Postal code</span>
              <input value={form.postal} onChange={(event) => set('postal', event.target.value)} />
            </label>
            <label className="field">
              <span>Homeowner</span>
              <input value={form.homeowner_name} onChange={(event) => set('homeowner_name', event.target.value)} required />
            </label>
            <label className="field">
              <span>Email</span>
              <input type="email" value={form.homeowner_email} onChange={(event) => set('homeowner_email', event.target.value)} />
            </label>
            <label className="field">
              <span>Phone</span>
              <input value={form.homeowner_phone} onChange={(event) => set('homeowner_phone', event.target.value)} />
            </label>
            <label className="field">
              <span>Date of loss</span>
              <input type="date" value={form.date_of_loss} onChange={(event) => set('date_of_loss', event.target.value)} required />
            </label>
            <label className="field">
              <span>Carrier</span>
              <input value={form.carrier_name} onChange={(event) => set('carrier_name', event.target.value)} />
            </label>
            <label className="field">
              <span>Carrier response</span>
              <select value={form.carrier_response} onChange={(event) => set('carrier_response', event.target.value)}>
                {meta.carrier_responses.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <ErrorNote>{error}</ErrorNote>
          <button className="btn btn-primary" type="submit" disabled={busy}>
            {busy ? 'Saving…' : 'Save facts'}
          </button>
        </form>
      </details>
      <details className="fold">
        <summary>Activity</summary>
        <ActivityList detail={detail} meta={meta} plain />
        <AccessList detail={detail} />
      </details>
    </div>
  );
}

function ChecklistEditor({ detail, session, meta, onSaved }) {
  return (
    <div className="stack">
      <p className="ho-status checklist-gate">{checklistLine(detail.packet)}</p>
      <MaterialsCard detail={detail} session={session} meta={meta} editing onSaved={onSaved} />
      <MeasurementNotes detail={detail} session={session} onSaved={onSaved} />
      <p className="hint">Save each section when the note is ready.</p>
      {detail.checklist.map((item) => (
        <ChecklistCard key={item.key} item={item} packetId={detail.packet.id} session={session} meta={meta} photos={detail.photos.filter((photo) => photo.tag === item.key)} onSaved={onSaved} />
      ))}
    </div>
  );
}

function MeasurementNotes({ detail, session, onSaved }) {
  const packet = detail.packet;
  const [notes, setNotes] = useState(packet.measurement_notes);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setNotes(packet.measurement_notes);
  }, [packet.measurement_notes, packet.updated_at]);

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await api(`/api/packets/${packet.id}`, {
        method: 'PATCH',
        session,
        body: {
          address: packet.address,
          city: packet.city,
          postal: packet.postal,
          homeowner_name: packet.homeowner_name,
          homeowner_email: packet.homeowner_email,
          homeowner_phone: packet.homeowner_phone,
          date_of_loss: packet.date_of_loss,
          carrier_name: packet.carrier_name,
          carrier_response: packet.carrier_response,
          measurement_notes: notes,
        },
      });
      onSaved(result, 'Measurement notes saved.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="section" onSubmit={save}>
      <h2>Measurement notes</h2>
      <p className="hint">Transcribed from the measurement report.</p>
      <label className="field">
        <span>Additional measurement notes</span>
        <textarea
          rows={4}
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          placeholder="Optional notes from the report"
        />
      </label>
      <ErrorNote>{error}</ErrorNote>
      <button className="btn btn-primary" type="submit" disabled={busy}>
        {busy ? 'Saving…' : 'Save measurement notes'}
      </button>
    </form>
  );
}

function ChecklistCard({ item, packetId, session, meta, photos, onSaved }) {
  const [status, setStatus] = useState(item.status);
  const [notes, setNotes] = useState(item.notes);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setStatus(item.status);
    setNotes(item.notes);
  }, [item.status, item.notes, item.updated_at]);

  async function save() {
    setBusy(true);
    setError('');
    try {
      const result = await api(`/api/packets/${packetId}/checklist/${item.key}`, {
        method: 'PUT',
        session,
        body: { status, notes },
      });
      onSaved(result, `${item.title} saved.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="section checklist">
      <h2>{item.title}</h2>
      <p className="hint">{item.prompt}</p>
      <div className="seg" role="radiogroup" aria-label={`${item.title} status`}>
        {meta.check_status.map((option) => (
          <button key={option.id} type="button" className={status === option.id ? 'on' : ''} onClick={() => setStatus(option.id)}>
            {option.label}
          </button>
        ))}
      </div>
      <label className="field">
        <span>Notes</span>
        <textarea rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} />
      </label>
      {photos.length ? (
        <ul className="mini-photos">
          {photos.map((photo) => (
            <li key={photo.id}>{photo.original_name}</li>
          ))}
        </ul>
      ) : null}
      <ErrorNote>{error}</ErrorNote>
      <button className="btn btn-primary" type="button" disabled={busy} onClick={save}>
        {busy ? 'Saving…' : 'Save section'}
      </button>
    </section>
  );
}

function FileDesk({ detail, session, meta, role, onSaved, locked }) {
  const kinds =
    role === 'contractor'
      ? (meta.role_doc_kinds?.contractor || []).filter((kind) => kind !== 'correspondence')
      : meta.field_doc_kinds?.[role] || meta.role_doc_kinds[role] || [];
  const [kind, setKind] = useState(kinds[0] || 'other');
  useEffect(() => {
    if (!kinds.includes(kind)) setKind(kinds[0] || 'other');
  }, [role, kind, kinds]);
  const [tag, setTag] = useState('overview');
  const [caption, setCaption] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function send(path, file, fields) {
    const form = new FormData();
    form.append('file', file);
    Object.entries(fields).forEach(([key, value]) => form.append(key, value));
    return api(path, { method: 'POST', form, session });
  }

  async function onPhoto(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      const result = await send(`/api/packets/${detail.packet.id}/photos`, file, { tag, caption });
      setCaption('');
      onSaved(result, 'Photo added.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function onDoc(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      const result = await send(`/api/packets/${detail.packet.id}/documents`, file, { kind });
      onSaved(result, 'File added.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      {locked ? <p className="callout">{locked}</p> : null}
      <PhotoFolder photos={detail.photos} />
      {role === 'contractor' ? (
        <details className="fold">
          <summary>+ Add photo</summary>
          <div className="form-grid">
            <label className="field">
              <span>Tag</span>
              <select value={tag} onChange={(event) => setTag(event.target.value)}>
                {meta.photo_tags.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Caption</span>
              <input value={caption} onChange={(event) => setCaption(event.target.value)} />
            </label>
          </div>
          <label className="file-btn">
            Upload photo
            <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" disabled={busy || !!locked} onChange={onPhoto} />
          </label>
        </details>
      ) : null}
      <DocumentList
        title={role === 'contractor' ? 'Documents' : 'Files'}
        documents={detail.documents.filter((doc) => kinds.includes(doc.kind))}
        meta={meta}
        grouped={role === 'contractor'}
        showMeta
      />
      <details className="fold">
        <summary>+ Upload file</summary>
        <label className="field">
          <span>File kind</span>
          <select value={kind} onChange={(event) => setKind(event.target.value)}>
            {kinds.map((key) => (
              <option key={key} value={key}>
                {meta.doc_kinds[key]}
              </option>
            ))}
          </select>
        </label>
        <label className="file-btn">
          Upload file
          <input type="file" accept=".pdf,.esx,.txt,.csv,.png,.jpg,.jpeg,.webp,.doc,.docx,.xls,.xlsx,.zip" disabled={busy || !!locked} onChange={onDoc} />
        </label>
      </details>
      <ErrorNote>{error}</ErrorNote>
    </div>
  );
}

function DocumentList({ documents, title = 'Files', meta, grouped = false, showMeta = false }) {
  if (!documents.length) return <p className="muted">No files yet.</p>;
  if (grouped && meta) {
    return (
      <section className="section doc-folder">
        <h2>{title}</h2>
        <DocumentGroups documents={documents} meta={meta} showMeta={showMeta} />
      </section>
    );
  }
  return (
    <section className="section doc-folder">
      <details className="fold doc-fold">
        <summary>
          <span className="doc-label">
            {title} ({documents.length})
          </span>
        </summary>
        <CompactFileList documents={documents} showMeta />
      </details>
    </section>
  );
}

export function SummaryBody({ detail, showInternals = true }) {
  const meta = useMeta();
  const { packet } = detail;
  return (
    <div className="sheet">
      <p className="kicker">ClaimPacket summary {packet.is_sample ? '· Sample data' : ''}</p>
      <h2>
        {packet.address}
        <br />
        <span>
          {packet.city}, {packet.state_name} {packet.postal}
        </span>
      </h2>
      <dl className="facts">
        <div>
          <dt>Homeowner</dt>
          <dd>{packet.homeowner_name}</dd>
        </div>
        <div>
          <dt>Contact</dt>
          <dd>{[packet.homeowner_phone, packet.homeowner_email].filter(Boolean).join(' · ') || '—'}</dd>
        </div>
        <div>
          <dt>Date of loss</dt>
          <dd>{formatDay(packet.date_of_loss)}</dd>
        </div>
        <div>
          <dt>Carrier response</dt>
          <dd>
            {packet.carrier_name ? `${packet.carrier_name} · ` : ''}
            {packet.carrier_response_label}
          </dd>
        </div>
        <div>
          <dt>Milestone</dt>
          <dd>{packet.milestone_label}</dd>
        </div>
        <div>
          <dt>Packet id</dt>
          <dd>
            {packet.short_id}
            {showInternals ? (
              <>
                <br />
                {packet.drop_address}
              </>
            ) : null}
          </dd>
        </div>
      </dl>
      <ComparisonCard detail={detail} meta={meta} />
      <MaterialsCard detail={detail} meta={meta} />
      {packet.measurement_notes ? (
        <>
          <h3>Measurement notes</h3>
          <p className="preserve">{packet.measurement_notes}</p>
        </>
      ) : null}
      <h3>Checklist</h3>
      <table>
        <thead>
          <tr>
            <th>Section</th>
            <th>Status</th>
            <th>Notes</th>
          </tr>
        </thead>
        <tbody>
          {detail.checklist.map((item) => (
            <tr key={item.key}>
              <td>{item.title}</td>
              <td>{meta.check_status.find((status) => status.id === item.status)?.label}</td>
              <td>{item.notes || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>Photos</h3>
      {detail.photos.length ? (
        <ul>
          {detail.photos.map((photo) => (
            <li key={photo.id}>
              {photo.tag} — {photo.original_name}
              {photo.caption ? ` — ${photo.caption}` : ''}
            </li>
          ))}
        </ul>
      ) : (
        <p>None.</p>
      )}
      <h3>Documents</h3>
      {detail.documents.length ? (
        <ul>
          {detail.documents.map((doc) => (
            <li key={doc.id}>
              {doc.kind_label} — {doc.original_name}
            </li>
          ))}
        </ul>
      ) : (
        <p>None.</p>
      )}
      <h3>Carrier correspondence</h3>
      {detail.correspondence?.length ? (
        <ul>
          {detail.correspondence.map((entry) => (
            <li key={entry.id}>
              {formatDay(entry.occurred_on)} — {entry.channel_label} — {entry.direction_label} — {entry.subject}
            </li>
          ))}
        </ul>
      ) : (
        <p>None.</p>
      )}
      <h3>Homeowner authorizations</h3>
      {detail.authorizations.length ? (
        <ul>
          {detail.authorizations.map((auth) => (
            <li key={auth.id}>
              {formatWhen(auth.granted_at)} — {auth.display_name} ({auth.role_label})
              {auth.attested_at ? ` — appraiser attested ${formatWhen(auth.attested_at)}` : ''}
            </li>
          ))}
        </ul>
      ) : (
        <p>None yet. Access is granted by the homeowner.</p>
      )}
      <p className="disclaimer">{detail.disclaimer}</p>
    </div>
  );
}

function AccessList({ detail }) {
  return (
    <section className="section">
      <h2>Homeowner authorizations</h2>
      {detail.authorizations.length === 0 ? (
        <p className="muted">No professional has been granted access. Only the homeowner can grant it.</p>
      ) : (
        <ul className="log">
          {detail.authorizations.map((auth) => (
            <li key={auth.id}>
              <strong>{auth.display_name}</strong>
              <span>{auth.role_label}</span>
              {auth.is_sample ? <span className="sample-flag">Sample listing</span> : null}
              <time dateTime={auth.granted_at}>{formatWhen(auth.granted_at)}</time>
              {auth.role === 'appraiser' ? (
                <span>{auth.attested_at ? `Attested ${formatWhen(auth.attested_at)}` : 'Attestation not recorded yet'}</span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ActivityList({ detail, meta, plain = false }) {
  const body = (
    <>
      <ol className="log">
        {detail.activity.map((item) => (
          <li key={item.id}>
            <time dateTime={item.created_at}>{formatWhen(item.created_at)}</time>
            <strong>
              {item.actor_name} · {actorLabel(item.actor_role, meta)}
            </strong>
            <p>{item.summary}</p>
          </li>
        ))}
      </ol>
    </>
  );
  if (plain) return body;
  return (
    <section className="section">
      <h2>Activity</h2>
      {body}
    </section>
  );
}

const HOMEOWNER_TABS = [
  ['overview', 'Overview'],
  ['report', 'Report'],
  ['files', 'Files'],
  ['help', 'Help'],
];

function contractorOnPacket(detail) {
  const hit = [...(detail.activity || [])].reverse().find((item) => item.actor_role === 'contractor' && item.actor_name);
  return (hit?.actor_name || 'Your contractor').replace(/\s*\(demo\)\s*$/i, '');
}

function guessAdjusterEmail(detail) {
  const blobs = (detail.correspondence || []).map((entry) => `${entry.sender} ${entry.body}`);
  for (const blob of blobs) {
    const match = String(blob).match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
    if (match) return match[0];
  }
  return 'adjuster@insurer.com';
}

function reportSubject(packet, claim) {
  const number = claim.trim() || packet.claim_number || '—';
  return `Claim #${number} — Inspection Report & Documentation (${packet.address})`;
}

function reportBody(detail, claim) {
  const packet = detail.packet;
  const comparison = detail.comparison || {};
  const deltas = detail.deltas || {};
  const materials = detail.materials || {};
  const notes = (detail.checklist || []).filter((item) => item.notes).map((item) => `- ${item.title}: ${item.notes}`);
  const files = (detail.documents || []).map((doc) => `- ${doc.kind_label}: ${doc.original_name}`);
  const reportUrl = `${window.location.origin}/h/${packet.short_id}/report`;
  return [
    'Hello,',
    '',
    `I am sending my property report for ${packet.address}, ${packet.city}, ${packet.state} ${packet.postal}.`,
    `Claim number: ${claim.trim() || packet.claim_number || '(add your claim number)'}`,
    `Date of loss: ${packet.date_of_loss || ''}`,
    packet.carrier_name ? `Insurance company: ${packet.carrier_name}` : '',
    '',
    'This note is from me, the homeowner. It gathers the inspection notes, roof measurements, comparison figures, photos, and file names already on my packet.',
    '',
    materials.shingle_exposure || materials.shingle_length
      ? `Existing shingle: ${materials.shingle_exposure || '—'} exposure, ${materials.shingle_length || '—'} overall length.`
      : '',
    materials.suggested_product || materials.suggested_exposure || materials.suggested_length
      ? `ITEL suggested repair: ${materials.suggested_product || 'product not named'}, ${materials.suggested_exposure || '—'} exposure, ${materials.suggested_length || '—'} overall length.`
      : '',
    materials.shingle_comparison?.callout || '',
    comparison.measurement?.squares != null ? `Roof size: ${comparison.measurement.squares} sq measured, ${comparison.carrier?.squares ?? '—'} sq allowed.` : '',
    deltas.squares_carrier_vs_measurement != null ? `Roof size gap: ${deltas.squares_carrier_vs_measurement} sq.` : '',
    comparison.contractor?.rcv != null ? `Repair total: $${comparison.contractor.rcv} contractor, $${comparison.carrier?.rcv ?? '—'} insurer.` : '',
    '',
    notes.length ? 'Inspection notes:' : '',
    ...notes,
    '',
    files.length ? 'Files on the packet:' : 'Files on the packet: none yet.',
    ...files,
    '',
    `Full report: ${reportUrl}`,
    '',
    packet.homeowner_name || '',
  ]
    .filter((line) => line !== '')
    .join('\n');
}

function HomeownerView({ detail, meta, session, onSaved, reportView }) {
  const [tab, setTab] = useState(reportView ? 'report' : 'overview');
  const [sendOpen, setSendOpen] = useState(false);

  useEffect(() => {
    if (reportView) setTab('report');
  }, [reportView]);

  return (
    <div className="ho-page">
      <header className="ho-top">
        <h1>{detail.packet.address}</h1>
        <p className="ho-sub">
          {detail.packet.claim_number ? `Claim ${detail.packet.claim_number}` : 'Claim number not added'}
          {detail.packet.carrier_name ? ` · ${detail.packet.carrier_name}` : ''}
        </p>
        <span className="ho-status">{homeownerStatus(detail)}</span>
      </header>
      <nav className="ho-tabs" role="tablist" aria-label="Homeowner sections">
        {HOMEOWNER_TABS.map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? 'on' : ''} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </nav>
      {tab === 'overview' ? (
        <HomeownerOverview detail={detail} meta={meta} onSend={() => setSendOpen(true)} onHelp={() => setTab('help')} onReport={() => setTab('report')} />
      ) : null}
      {tab === 'report' ? <HomeownerReport detail={detail} meta={meta} /> : null}
      {tab === 'files' ? <HomeownerFiles detail={detail} meta={meta} session={session} onSaved={onSaved} /> : null}
      {tab === 'help' ? <HomeownerNext detail={detail} session={session} onSaved={onSaved} onOpenSend={() => setSendOpen(true)} /> : null}
      <nav className="ho-bottom" aria-label="Homeowner sections">
        {HOMEOWNER_TABS.map(([key, label]) => (
          <button key={key} type="button" className={tab === key ? 'on' : ''} onClick={() => setTab(key)}>
            <TabIcon name={key} />
            {label}
          </button>
        ))}
      </nav>
      <SendReportSheet open={sendOpen} detail={detail} session={session} onSaved={onSaved} onClose={() => setSendOpen(false)} onOpenReport={() => setTab('report')} />
    </div>
  );
}

function TabIcon({ name }) {
  const paths = {
    overview: 'M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-5H10v5H5a1 1 0 0 1-1-1z',
    checklist: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01',
    report: 'M6 3h8l4 4v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zm7 1.5V8h3.5',
    files: 'M4 7h6l2 2h8v10H4z',
    letters: 'M4 6h16v12H4zM4 7l8 6 8-6',
    help: 'M12 21a9 9 0 1 0-9-9 9 9 0 0 0 9 9zm0-13a2.4 2.4 0 0 1 1.6 4.2c-.5.4-.8.8-.8 1.4V14M12 17h.01',
  };
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d={paths[name]} />
    </svg>
  );
}

function HomeownerOverview({ detail, meta, onSend, onHelp, onReport }) {
  const packet = detail.packet;
  const sent = Boolean(packet.sent_to_insurer_at);
  const ready = Boolean(packet.checklist_complete);
  const locked = !sent && !ready;
  const contractor = contractorOnPacket(detail);
  const done = packet.checklist_done || 0;
  const total = packet.checklist_total || 0;
  return (
    <div className="stack">
      <section className={locked ? 'ho-hero preparing' : 'ho-hero'}>
        <span className="ho-hero-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.8">
            <path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1z" />
          </svg>
        </span>
        <h2>{sent ? 'Report Sent to Adjuster' : ready ? 'Your Claim Report is Ready' : 'Your Report Is Being Prepared'}</h2>
        {locked ? (
          <p>
            {done} of {total} inspection items complete — your contractor is finishing up your documentation
          </p>
        ) : (
          <p>Includes your inspection, roof measurements, comparison, and all photos.</p>
        )}
        <button className="ho-hero-btn" type="button" disabled={locked} onClick={onSend}>
          Send Report to Adjuster
        </button>
        {locked ? <p className="ho-hero-note">Unlocks automatically once your contractor finishes the packet</p> : null}
        <button className="ho-hero-link" type="button" onClick={onReport}>
          Preview report
        </button>
      </section>
      <section className="ho-card">
        <h2>Summary</h2>
        <HomeownerComparison detail={detail} meta={meta} />
      </section>
      <section className="ho-card">
        <h2>Your claim team</h2>
        <div className="ho-person">
          <strong>{contractor}</strong>
          <span>Contractor</span>
        </div>
        {detail.authorizations.map((auth) => (
          <div key={auth.id} className="ho-person">
            <strong>{auth.display_name}</strong>
            <span>{auth.role_label}</span>
            {auth.email || auth.phone ? (
              <a href={auth.email ? `mailto:${auth.email}` : `tel:${auth.phone}`}>Contact</a>
            ) : null}
          </div>
        ))}
        <button className="btn btn-ghost" type="button" onClick={onHelp}>
          Need help?
        </button>
      </section>
    </div>
  );
}

function HomeownerFiles({ detail, meta, session, onSaved }) {
  const kinds = meta.homeowner_upload_kinds || [];
  return (
    <div className="stack">
      <PhotoFolder photos={detail.photos} />
      <DocumentList title="Documents" documents={detail.documents} meta={meta} grouped showMeta />
      <InsuranceDesk detail={detail} session={session} meta={meta} onSaved={onSaved} kinds={kinds} collapsed title="+ Upload insurance doc" />
    </div>
  );
}

function HomeownerReport({ detail, meta }) {
  const packet = detail.packet;
  return (
    <article className="stack ho-report">
      <div className="actions no-print">
        <button className="btn btn-primary" type="button" onClick={() => window.print()}>
          Print / Save PDF
        </button>
      </div>
      <section className="ho-card">
        <p className="kicker">Homeowner report {packet.is_sample ? '· Sample' : ''}</p>
        <h2>{packet.address}</h2>
        <p>
          {packet.homeowner_name} · {packet.city}, {packet.state_name} {packet.postal}
        </p>
        <dl className="facts">
          <div>
            <dt>Claim number</dt>
            <dd>{packet.claim_number || '—'}</dd>
          </div>
          <div>
            <dt>Date of loss</dt>
            <dd>{formatDay(packet.date_of_loss)}</dd>
          </div>
          <div>
            <dt>Insurer</dt>
            <dd>
              {packet.carrier_name || '—'} · {packet.carrier_response_label}
            </dd>
          </div>
        </dl>
        <p className="disclaimer micro">You send this report. It records inspection facts and file names. It is not a coverage opinion or legal advice.</p>
      </section>
      <MaterialsCard detail={detail} meta={meta} />
      <section className="ho-card">
        <h2>Inspection notes</h2>
        <ul className="file-list">
          {detail.checklist.map((item) => (
            <li key={item.key}>
              <strong>
                {item.title} · {meta.check_status.find((status) => status.id === item.status)?.label}
              </strong>
              <span>{item.notes || 'No note.'}</span>
            </li>
          ))}
        </ul>
        {packet.measurement_notes ? <p className="preserve">{packet.measurement_notes}</p> : null}
      </section>
      <section className="ho-card">
        <h2>Estimate summary</h2>
        <HomeownerComparison detail={detail} meta={meta} />
      </section>
      <PhotoFolder photos={detail.photos} />
      <section className="ho-card doc-folder">
        <h2>Attached files</h2>
        {detail.documents.length ? <CompactFileList documents={detail.documents} showMeta /> : <p className="muted">No files yet.</p>}
      </section>
    </article>
  );
}

function SendReportSheet({ open, detail, session, onSaved, onClose, onOpenReport }) {
  const packet = detail.packet;
  const [email, setEmail] = useState(() => guessAdjusterEmail(detail));
  const [claim, setClaim] = useState(packet.claim_number || '');
  const [subject, setSubject] = useState(() => reportSubject(packet, packet.claim_number || ''));
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [askMark, setAskMark] = useState(false);

  useEffect(() => {
    setEmail(guessAdjusterEmail(detail));
    setClaim(packet.claim_number || '');
    setSubject(reportSubject(packet, packet.claim_number || ''));
  }, [packet.updated_at, packet.claim_number, detail.correspondence]);

  const body = reportBody(detail, claim);
  const photos = detail.photos.length;
  const files = detail.documents.length;

  function mailHref() {
    return `mailto:${email.trim()}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  }

  async function copyEmail() {
    const ok = await copyText(`To: ${email.trim()}\nSubject: ${subject}\n\n${body}`);
    setCopied(ok);
  }

  async function markSent() {
    setBusy(true);
    setError('');
    try {
      const result = await api(`/api/packets/${packet.id}/sent-to-insurer`, {
        method: 'POST',
        session,
        body: { claim_number: claim },
      });
      setAskMark(false);
      onSaved(result, result.already_sent ? 'This report was already marked as sent.' : 'Marked as sent to your adjuster.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} title="Send Report to Adjuster" onClose={onClose} className="sheet">
      <div className="sheet-body">
        <p className="hint">You send this report to your adjuster.</p>
        <p className="ho-badge">
          Inspection & shingle specs · Comparison · {photos} photo{photos === 1 ? '' : 's'} · {files} file{files === 1 ? '' : 's'}
        </p>
        <label className="field">
          <span>Adjuster email</span>
          <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="adjuster@insurer.com" />
        </label>
        <label className="field">
          <span>Claim number</span>
          <input value={claim} maxLength={80} onChange={(event) => setClaim(event.target.value)} />
        </label>
        <div className="actions">
          <a className="btn btn-primary" href={mailHref()} onClick={() => setAskMark(true)}>
            Email Report to Adjuster
          </a>
          <button
            className="btn btn-ghost"
            type="button"
            onClick={() => {
              onOpenReport();
              onClose();
            }}
          >
            Open / Save PDF Report
          </button>
        </div>
        {packet.sent_to_insurer_at ? <p className="status-ok">Marked as sent · {formatWhen(packet.sent_to_insurer_at)}</p> : null}
        <button className={`btn btn-block ${askMark && !packet.sent_to_insurer_at ? 'btn-primary' : 'btn-ghost'}`} type="button" disabled={busy || (!packet.sent_to_insurer_at && !packet.checklist_complete)} onClick={markSent}>
          {busy ? 'Saving…' : 'Mark as Sent to Adjuster'}
        </button>
        {!packet.sent_to_insurer_at && !packet.checklist_complete ? <p className="hint">Unlocks automatically once your contractor finishes the packet</p> : null}
        {askMark && !packet.sent_to_insurer_at ? <p className="hint">After the email opens, tap Mark as Sent to Adjuster to record it on your packet.</p> : null}
        <details className="sum-more">
          <summary>Edit subject or copy</summary>
          <label className="field">
            <span>Subject</span>
            <input value={subject} onChange={(event) => setSubject(event.target.value)} />
          </label>
          <button className="btn btn-ghost btn-block" type="button" onClick={copyEmail}>
            {copied ? 'Email copied' : 'Copy email text'}
          </button>
        </details>
        <ErrorNote>{error}</ErrorNote>
      </div>
    </Modal>
  );
}

function homeownerStatus(detail) {
  const packet = detail.packet || detail;
  const steps = packet.progress?.steps || [];
  const escalated = steps.find((step) => step.key === 'escalated');
  const sent = steps.find((step) => step.key === 'sent_to_insurer');
  if (escalated?.done) return 'Shared with a professional';
  if (sent?.done || packet.sent_to_insurer_at) return 'Sent to insurer';
  if (!packet.checklist_complete) return 'Being prepared';
  return 'Ready to send';
}

function HomeownerNext({ detail, session, onSaved, onOpenSend }) {
  const packet = detail.packet;
  const sent = Boolean(packet.sent_to_insurer_at);
  const [showOptions, setShowOptions] = useState(sent || detail.authorizations.length > 0);

  useEffect(() => {
    if (packet.sent_to_insurer_at || detail.authorizations.length > 0) setShowOptions(true);
  }, [packet.updated_at, packet.sent_to_insurer_at, detail.authorizations.length]);

  return (
    <div className="stack">
      <section className="ho-card">
        <h2>Your next step</h2>
        <p className="kicker">Step 1</p>
        <h3>Send your packet to your insurance company</h3>
        <p className="hint">You send this report to your adjuster from the button on Overview.</p>
        <button className="btn btn-primary" type="button" disabled={!sent && !packet.checklist_complete} onClick={onOpenSend}>
          Send Report to Adjuster
        </button>
        {!sent && !packet.checklist_complete ? <p className="hint">Unlocks automatically once your contractor finishes the packet</p> : null}
        {sent ? <p className="status-ok">Marked as sent · {formatWhen(packet.sent_to_insurer_at)}</p> : null}
      </section>
      <section className="ho-card">
        <p className="kicker">Step 2</p>
        <h3>Still denied or unresolved?</h3>
        <p className="hint">You decide whether to share this packet.</p>
        {showOptions ? null : (
          <button className="btn btn-ghost btn-block" type="button" onClick={() => setShowOptions(true)}>
            Still denied / unresolved — show my options
          </button>
        )}
      </section>
      {showOptions ? <OptionsGuide detail={detail} session={session} onSaved={onSaved} /> : null}
    </div>
  );
}

function OptionsGuide({ detail, session, onSaved }) {
  const guide = detail.guide;
  const [directory, setDirectory] = useState(null);
  const [dirError, setDirError] = useState('');
  const [pending, setPending] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [invite, setInvite] = useState({ role: guide.options[0]?.role || 'appraiser', email: '', name: '' });
  const [draft, setDraft] = useState(null);

  useEffect(() => {
    let live = true;
    api(`/api/directory?state=${detail.packet.state}`, { session }).then(
      (result) => {
        if (live) setDirectory(result);
      },
      (err) => {
        if (live) setDirError(err.message);
      }
    );
    return () => {
      live = false;
    };
  }, [detail.packet.state, detail.packet.updated_at, session.role, session.actor]);

  async function grant(body) {
    setBusy(true);
    setError('');
    try {
      const result = await api(`/api/packets/${detail.packet.id}/access`, { method: 'POST', session, body });
      setPending(null);
      onSaved(result, result.already_granted ? 'Access was already on the packet.' : 'Read-only access granted. The time is on the activity log.');
      if (body.email) {
        const subject = encodeURIComponent(`Property packet for ${detail.packet.address}`);
        const mail = encodeURIComponent(
          `I am sharing read-only access to my property packet.\n\n${detail.packet.share_url}\n\nClaimPacket did not choose this recipient.`
        );
        setDraft(`mailto:${body.email}?subject=${subject}&body=${mail}`);
      } else {
        setDraft(null);
      }
      return result;
    } catch (err) {
      setError(err.message);
      return null;
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      {detail.authorizations.length ? (
        <section className="section confirm-card">
          <h2>You shared your packet</h2>
          <p>You granted read-only access. That choice is yours.</p>
          <ul className="share-confirm">
            {detail.authorizations.map((auth) => (
              <li key={auth.id}>
                <strong>{auth.role_label}</strong> · {auth.display_name}
                <span>{formatWhen(auth.granted_at)}</span>
              </li>
            ))}
          </ul>
          <p className="hint">{detail.progress?.privacy_note}</p>
        </section>
      ) : null}
      <section className="callout callout-rule">
        <h2>Your decision</h2>
        <p>{guide.hard_rule}</p>
      </section>
      {guide.alabama_note ? <p className="statute">{guide.alabama_note}</p> : null}
      {guide.florida_disclosure ? <p className="statute">{guide.florida_disclosure}</p> : null}
      <div className={`compare cols-${guide.options.length}`}>
        {guide.options.map((option) => (
          <article key={option.role} className="section">
            <h2>{option.title}</h2>
            <p>{option.summary}</p>
            <dl>
              <dt>Works for</dt>
              <dd>{option.works_for}</dd>
              <dt>Typical work</dt>
              <dd>{option.focus}</dd>
              <dt>Limit</dt>
              <dd>{option.limit}</dd>
            </dl>
            {option.statutory_note ? <p className="statute">{option.statutory_note}</p> : null}
          </article>
        ))}
      </div>

      <section className="section">
        <h2>Invite someone you already know</h2>
        <p className="hint">Grant read-only access to someone you already know. ClaimPacket does not suggest whom to invite.</p>
        <div className="form-grid">
          <label className="field">
            <span>Role</span>
            <select value={invite.role} onChange={(event) => setInvite({ ...invite, role: event.target.value })}>
              {guide.options.map((option) => (
                <option key={option.role} value={option.role}>
                  {option.title}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Their name</span>
            <input value={invite.name} onChange={(event) => setInvite({ ...invite, name: event.target.value })} />
          </label>
          <label className="field">
            <span>Their email</span>
            <input type="email" value={invite.email} onChange={(event) => setInvite({ ...invite, email: event.target.value })} />
          </label>
        </div>
        <button
          className="btn btn-primary"
          type="button"
          disabled={busy || !invite.email}
          onClick={() => grant({ role: invite.role, email: invite.email, name: invite.name })}
        >
          Grant read-only access
        </button>
        {draft ? (
          <p className="status-ok">
            Access is on the log.{' '}
            <a href={draft}>Open an email draft</a>
          </p>
        ) : null}
      </section>

      <section className="section">
        <h2>Sample directory · {guide.state_name}</h2>
        <p className="hint">{guide.sort_note} Sample listings only.</p>
        {directory?.florida_disclosure ? <p className="statute">{directory.florida_disclosure}</p> : null}
        {directory?.alabama_note ? <p className="statute">{directory.alabama_note}</p> : null}
        <ErrorNote>{dirError}</ErrorNote>
        {(directory?.groups || []).map((group) => (
          <div key={group.role} className="directory-group">
            <h3>{group.title}</h3>
            {group.statutory_note ? <p className="statute">{group.statutory_note}</p> : null}
            <div className="person-grid">
              {group.people.map((person) => (
                <article key={person.id} className="person">
                  <span className="sample-flag">Sample</span>
                  <h4>{person.firm}</h4>
                  <p>{person.contact_name}</p>
                  <p className="muted">
                    {person.city}, {person.state}
                  </p>
                  <p className="muted">{person.license_label}</p>
                  <p>
                    <a href={`tel:${person.phone}`}>{person.phone}</a>
                    <br />
                    <a href={`mailto:${person.email}`}>{person.email}</a>
                  </p>
                  <button className="btn btn-primary" type="button" onClick={() => setPending(person)}>
                    Grant Read-Only Packet Access
                  </button>
                </article>
              ))}
            </div>
          </div>
        ))}
      </section>
      <ErrorNote>{error}</ErrorNote>
      <AccessList detail={detail} />
      <Modal open={!!pending} title="Grant read-only access" onClose={() => setPending(null)}>
        {pending ? (
          <>
            <p>
              You are granting <strong>{pending.firm}</strong> ({pending.contact_name}) read-only access to this packet. ClaimPacket is not recommending this listing. You may grant access to more than one party.
            </p>
            <p className="hint">{pending.sample_label}</p>
            <div className="actions">
              <button className="btn btn-primary" type="button" disabled={busy} onClick={() => grant({ professional_id: pending.id })}>
                Grant Read-Only Packet Access
              </button>
              <button className="btn btn-ghost" type="button" onClick={() => setPending(null)}>
                Cancel
              </button>
            </div>
          </>
        ) : null}
      </Modal>
    </div>
  );
}

function ProWork({ detail, session, meta, onSaved }) {
  const appraisers = detail.authorizations.filter((auth) => auth.role === 'appraiser');
  const locked =
    session.role === 'appraiser' && appraisers.length > 0 && appraisers.every((auth) => !auth.attested_at)
      ? 'Uploads and milestone changes stay closed until you accept access and record the disinterested attestation.'
      : '';
  const [note, setNote] = useState('');
  const [mileNote, setMileNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [checked, setChecked] = useState({});

  async function accept(authorizationId) {
    setBusy(true);
    setError('');
    try {
      const result = await api(`/api/packets/${detail.packet.id}/attest`, {
        method: 'POST',
        session,
        body: { authorization_id: authorizationId, accepted: true },
      });
      onSaved(result, 'Attestation recorded.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function milestone(next) {
    setBusy(true);
    setError('');
    try {
      const result = await api(`/api/packets/${detail.packet.id}/milestone`, {
        method: 'POST',
        session,
        body: { milestone: next, note: mileNote },
      });
      setMileNote('');
      onSaved(result, `Milestone is now ${result.packet.milestone_label}.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function addNote(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await api(`/api/packets/${detail.packet.id}/notes`, { method: 'POST', session, body: { note } });
      setNote('');
      onSaved(result, 'Note added to the activity log.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      {session.role === 'appraiser' ? (
        <section className="section">
          <h2>Disinterested attestation</h2>
          <p>{meta.attestation}</p>
          {appraisers.map((auth) => (
            <div key={auth.id} className="attest-card">
              <p>
                <strong>{auth.display_name}</strong>
                <br />
                Granted {formatWhen(auth.granted_at)}
              </p>
              {auth.attested_at ? (
                <p className="status-ok">Accepted {formatWhen(auth.attested_at)}.</p>
              ) : (
                <>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={!!checked[auth.id]}
                      onChange={(event) => setChecked((current) => ({ ...current, [auth.id]: event.target.checked }))}
                    />
                    I confirm the statement above for this access grant.
                  </label>
                  <button className="btn btn-primary" type="button" disabled={!checked[auth.id] || busy} onClick={() => accept(auth.id)}>
                    Accept read-only access
                  </button>
                </>
              )}
            </div>
          ))}
        </section>
      ) : null}

      <section className="section">
        <h2>Milestone</h2>
        <p className="hint">Current: {detail.packet.milestone_label}.</p>
        <label className="field">
          <span>Note with the milestone</span>
          <textarea rows={3} value={mileNote} onChange={(event) => setMileNote(event.target.value)} disabled={!!locked} />
        </label>
        <div className="actions">
          <button className="btn btn-primary" type="button" disabled={busy || !!locked} onClick={() => milestone('in_review')}>
            Mark in review
          </button>
          <button className="btn btn-ghost" type="button" disabled={busy || !!locked} onClick={() => milestone('resolved')}>
            Mark resolved
          </button>
        </div>
      </section>

      <form className="section" onSubmit={addNote}>
        <h2>Status note</h2>
        <label className="field">
          <span>Note</span>
          <textarea rows={3} value={note} onChange={(event) => setNote(event.target.value)} disabled={!!locked} />
        </label>
        <button className="btn btn-ghost" type="submit" disabled={busy || !!locked || note.trim().length < 2}>
          Add note
        </button>
      </form>

      <FileDesk detail={detail} session={session} meta={meta} role={session.role} onSaved={onSaved} locked={locked} />
      {session.role === 'public_adjuster' ? (
        <>
          <InsuranceDesk detail={detail} session={session} meta={meta} onSaved={onSaved} />
          <CorrespondenceDesk detail={detail} session={session} meta={meta} onSaved={onSaved} />
        </>
      ) : null}
      <ErrorNote>{error}</ErrorNote>
    </div>
  );
}
