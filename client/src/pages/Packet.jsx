import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { actorLabel, formatDay, formatWhen } from '../format.js';
import { useMeta, useRoute, useSession } from '../session.jsx';
import { CopyLine, ErrorNote, MilestoneRail, Modal } from '../ui.jsx';
import { ComparisonCard, ComparisonEditor, CorrespondenceDesk, InsuranceDesk, MaterialsCard, UploadDigest } from './Records.jsx';

const TABS = {
  contractor: [
    ['overview', 'Overview'],
    ['checklist', 'Inspection'],
    ['files', 'Files'],
    ['compare', 'Compare'],
    ['insurance', 'Insurance'],
    ['letters', 'Letters'],
    ['summary', 'Summary'],
    ['activity', 'Activity'],
  ],
  homeowner: [
    ['summary', 'Summary'],
    ['upload', 'Upload'],
    ['next', 'Next step'],
  ],
  pro: [
    ['packet', 'Packet'],
    ['work', 'Your work'],
    ['activity', 'Activity'],
  ],
};

export function PacketPage({ id, homeownerView }) {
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
  const active = tabs.some(([key]) => key === tab) ? tab : tabs[0][0];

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

  return (
    <article className="packet">
      <header className="packet-hero">
        <p className="kicker">
          {packet.is_sample ? 'Sample packet · not a real claim' : 'Property packet'} · {packet.short_id}
        </p>
        <h1>{packet.address}</h1>
        <p className="lede">
          {packet.city}, {packet.state_name} {packet.postal}
          <br />
          {packet.homeowner_name}
          {packet.carrier_name ? ` · ${packet.carrier_name}` : ''} · {packet.carrier_response_label}
          {' · '}Loss {formatDay(packet.date_of_loss)}
        </p>
        {presentation === 'homeowner' ? (
          <p className="status-line">Status · {packet.milestone_label}</p>
        ) : (
          <MilestoneRail current={packet.milestone} />
        )}
        {presentation === 'contractor' ? (
          <div className="share-box">
            <CopyLine label="Homeowner link" value={packet.share_url} />
            <CopyLine label="Drop-in address" value={packet.drop_address} />
            <p className="hint">
              The drop-in address is this packet’s id for a CRM job. ClaimPacket does not host that mailbox. Point the CRM webhook at the bridge, and keep this address on the job record.
            </p>
          </div>
        ) : null}
      </header>

      {banner ? (
        <p className="status-ok" role="status">
          {banner}
        </p>
      ) : null}

      <div className="tabs" role="tablist" aria-label="Packet sections">
        {tabs.map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={active === key} className={active === key ? 'on' : ''} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </div>

      {active === 'overview' ? (
        <ContractorOverview
          detail={detail}
          session={session}
          meta={meta}
          onSaved={reloadFrom}
          onOpenCompare={() => setTab('compare')}
          onOpenChecklist={() => setTab('checklist')}
        />
      ) : null}
      {active === 'checklist' ? <ChecklistEditor detail={detail} session={session} meta={meta} onSaved={reloadFrom} /> : null}
      {active === 'files' && presentation === 'contractor' ? (
        <FileDesk detail={detail} session={session} meta={meta} role="contractor" onSaved={reloadFrom} />
      ) : null}
      {active === 'compare' ? (
        <div className="stack">
          <ComparisonCard detail={detail} meta={meta} />
          <ComparisonEditor detail={detail} session={session} meta={meta} onSaved={reloadFrom} />
        </div>
      ) : null}
      {active === 'insurance' ? <InsuranceDesk detail={detail} session={session} meta={meta} onSaved={reloadFrom} /> : null}
      {active === 'letters' ? <CorrespondenceDesk detail={detail} session={session} meta={meta} onSaved={reloadFrom} /> : null}
      {active === 'summary' ? (
        presentation === 'homeowner' ? (
          <HomeownerSummary detail={detail} session={session} meta={meta} onSaved={reloadFrom} />
        ) : (
          <Summary detail={detail} />
        )
      ) : null}
      {active === 'upload' ? <HomeownerUpload detail={detail} session={session} meta={meta} onSaved={reloadFrom} /> : null}
      {active === 'next' ? <HomeownerNext detail={detail} session={session} onSaved={reloadFrom} /> : null}
      {active === 'packet' ? <PacketRead detail={detail} meta={meta} /> : null}
      {active === 'work' ? <ProWork detail={detail} session={session} meta={meta} onSaved={reloadFrom} /> : null}
      {active === 'activity' ? <ActivityList detail={detail} meta={meta} /> : null}
    </article>
  );
}

function ContractorOverview({ detail, session, meta, onSaved, onOpenCompare, onOpenChecklist }) {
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

  const reviewed = detail.checklist.filter((item) => item.status !== 'open').length;

  return (
    <div className="stack">
      <ComparisonCard detail={detail} meta={meta} />
      <div className="actions">
        <button className="btn btn-ghost" type="button" onClick={onOpenCompare}>
          Review or edit figures
        </button>
      </div>
      <MaterialsCard detail={detail} meta={meta} onEdit={onOpenChecklist} />
      <section className="section">
        <h2>Contractor facts</h2>
        <p className="hint">
          Checklist {reviewed} of {detail.checklist.length} reviewed. State stays {packet.state_name} so the homeowner guide does not change.
        </p>
        <div className="actions">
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
        </div>
        {['pro_authorized', 'in_review', 'resolved'].includes(packet.milestone) ? (
          <p className="hint">The homeowner has moved this file past the contractor milestones. Fact edits still save. The milestone is updated by the homeowner’s grant and by the professional they authorized.</p>
        ) : null}
      </section>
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
        <label className="field">
          <span>Additional measurement notes</span>
          <textarea
            rows={4}
            value={form.measurement_notes}
            onChange={(event) => set('measurement_notes', event.target.value)}
            placeholder="Optional notes beside the comparison. This field still goes out on webhooks."
          />
        </label>
        <ErrorNote>{error}</ErrorNote>
        <button className="btn btn-primary" type="submit" disabled={busy}>
          {busy ? 'Saving…' : 'Save facts'}
        </button>
      </form>
      <AccessList detail={detail} />
    </div>
  );
}

function ChecklistEditor({ detail, session, meta, onSaved }) {
  return (
    <div className="stack">
      <MaterialsCard detail={detail} session={session} meta={meta} editing onSaved={onSaved} />
      <p className="hint">Walk the roof in this order. Save each section when the note is ready. Photos can be tagged to a section from Files.</p>
      {detail.checklist.map((item) => (
        <ChecklistCard key={item.key} item={item} packetId={detail.packet.id} session={session} meta={meta} photos={detail.photos.filter((photo) => photo.tag === item.key)} onSaved={onSaved} />
      ))}
    </div>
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
  const kinds = meta.field_doc_kinds?.[role] || meta.role_doc_kinds[role] || [];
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
      {role === 'contractor' ? (
        <section className="section">
          <h2>Field photos</h2>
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
        </section>
      ) : null}
      <section className="section">
        <h2>{role === 'contractor' ? 'Imported reports and letters' : 'Upload to this packet'}</h2>
        {role === 'contractor' ? (
          <p className="hint">Attach an EagleView, Hover, or Roofr PDF, a storm report, or a contractor estimate. A PDF with readable figures fills the comparison. Insurance documents and carrier letters have their own sections.</p>
        ) : null}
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
      </section>
      <ErrorNote>{error}</ErrorNote>
      <PhotoGrid photos={detail.photos} />
      <DocumentList documents={detail.documents.filter((doc) => kinds.includes(doc.kind))} />
    </div>
  );
}

function PhotoGrid({ photos }) {
  const [open, setOpen] = useState(null);
  if (!photos.length) return <p className="muted">No photos on this packet yet.</p>;
  return (
    <section className="section">
      <h2>Photos</h2>
      <div className="photo-grid">
        {photos.map((photo) => (
          <figure key={photo.id}>
            <button type="button" onClick={() => setOpen(photo)}>
              <img src={photo.url} alt={photo.caption || photo.original_name} />
            </button>
            <figcaption>
              <strong>{photo.tag}</strong>
              {photo.caption ? ` · ${photo.caption}` : ''}
              <br />
              <span className="muted">{photo.original_name}</span>
            </figcaption>
          </figure>
        ))}
      </div>
      {open ? (
        <div className="lightbox" role="dialog" aria-modal="true" aria-label={open.caption || open.original_name}>
          <button type="button" className="btn btn-ghost" onClick={() => setOpen(null)}>
            Close
          </button>
          <img src={open.url} alt={open.caption || open.original_name} />
          <p>{open.caption || open.original_name}</p>
        </div>
      ) : null}
    </section>
  );
}

function DocumentList({ documents }) {
  if (!documents.length) return <p className="muted">No imported files yet.</p>;
  return (
    <section className="section">
      <h2>Files</h2>
      <ul className="file-list">
        {documents.map((doc) => (
          <li key={doc.id}>
            <a href={doc.url}>{doc.original_name}</a>
            <span>{doc.kind_label}</span>
            <span className="muted">
              {doc.uploaded_by_name} · {formatWhen(doc.created_at)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function PacketRead({ detail, meta }) {
  return (
    <div className="stack">
      <ComparisonCard detail={detail} meta={meta} />
      <MaterialsCard detail={detail} meta={meta} />
      <section className="section">
        <h2>Inspection findings</h2>
        <p className="hint">{detail.disclaimer}</p>
        {detail.packet.measurement_notes ? (
          <>
            <h3>Measurement notes</h3>
            <p className="preserve">{detail.packet.measurement_notes}</p>
          </>
        ) : (
          <p className="muted">No additional measurement notes have been transcribed.</p>
        )}
      </section>
      {detail.checklist.map((item) => (
        <section key={item.key} className="section">
          <h2>{item.title}</h2>
          <p className={`status-pill status-${item.status}`}>{meta.check_status.find((s) => s.id === item.status)?.label}</p>
          {item.notes ? <p className="preserve">{item.notes}</p> : <p className="muted">No note.</p>}
        </section>
      ))}
      <PhotoGrid photos={detail.photos} />
      <DocumentList documents={detail.documents} />
      <AccessList detail={detail} />
    </div>
  );
}

function Summary({ detail }) {
  const { session } = useSession();
  const { go } = useRoute();
  const [error, setError] = useState('');

  async function download() {
    setError('');
    try {
      const manifest = await api(`/api/packets/${detail.packet.id}/manifest.json?download=1`, { session });
      const blob = new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `claimpacket-${detail.packet.short_id}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="stack">
      <section className="section">
        <h2>Packet summary</h2>
        <p className="hint">Print this page or download the JSON manifest to drop the file back into AccuLynx, JobNimbus, or another CRM.</p>
        <div className="actions">
          <button className="btn btn-primary" type="button" onClick={() => go(detail.packet.print_path)}>
            Open printable view
          </button>
          <button className="btn btn-ghost" type="button" onClick={download}>
            Download JSON manifest
          </button>
        </div>
        <ErrorNote>{error}</ErrorNote>
      </section>
      <SummaryBody detail={detail} />
    </div>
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

function ActivityList({ detail, meta }) {
  return (
    <section className="section">
      <h2>Activity</h2>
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
    </section>
  );
}

function HomeownerSummary({ detail, session, meta, onSaved }) {
  const [editing, setEditing] = useState(false);
  return (
    <div className="stack">
      <section className="section">
        <h2>Your claim packet summary</h2>
        <p className="hint">
          {detail.packet.carrier_name || 'Carrier not named'} · {detail.packet.carrier_response_label} · Loss {formatDay(detail.packet.date_of_loss)}
        </p>
      </section>
      <ComparisonCard detail={detail} meta={meta} />
      <div className="actions">
        <button className="btn btn-ghost" type="button" onClick={() => setEditing((open) => !open)}>
          {editing ? 'Close figure editor' : 'Correct a figure'}
        </button>
      </div>
      {editing ? <ComparisonEditor detail={detail} session={session} meta={meta} onSaved={onSaved} /> : null}
      <UploadDigest detail={detail} meta={meta} />
    </div>
  );
}

function HomeownerUpload({ detail, session, meta, onSaved }) {
  const kinds = (meta.homeowner_upload_kinds || []).filter((kind) => kind !== 'correspondence');
  return (
    <div className="stack">
      <InsuranceDesk
        detail={detail}
        session={session}
        meta={meta}
        onSaved={onSaved}
        kinds={kinds}
        title="Upload insurance docs or emails"
        hint="Add a policy declarations page, a carrier estimate, or a denial or partial approval letter. Paste a carrier email below, or upload the message as a file."
      />
      <CorrespondenceDesk detail={detail} session={session} meta={meta} onSaved={onSaved} />
    </div>
  );
}

function HomeownerNext({ detail, session, onSaved }) {
  const { go } = useRoute();
  const roles = detail.guide.options.map((option) => option.title).join(', ');
  return (
    <div className="stack">
      <section className="section">
        <h2>Your next step</h2>
        <p>
          You can keep this packet and save or print a copy. If you want representation, you can grant read-only access to one of these roles for {detail.guide.state_name}: {roles}. That choice is yours.
        </p>
        <button className="btn btn-primary" type="button" onClick={() => go(`${detail.packet.print_path}?plain=1`)}>
          Save or print your packet
        </button>
      </section>
      <OptionsGuide detail={detail} session={session} onSaved={onSaved} />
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
        <p className="hint">
          If you already have a professional, grant that person read-only access. ClaimPacket does not suggest whom to invite. This demo records the grant. It does not send mail from the server. You can open an email draft afterward.
        </p>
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
        <p className="hint">{guide.sort_note} Every card below is fictional demo data.</p>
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
        <p className="hint">Current: {detail.packet.milestone_label}. A professional can mark In Review or Resolved.</p>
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
