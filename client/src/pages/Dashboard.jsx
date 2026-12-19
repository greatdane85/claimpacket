import { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { formatDay } from '../format.js';
import { useMeta, useRoute, useSession } from '../session.jsx';
import { ErrorNote, MiniRail, ProgressTimeline } from '../ui.jsx';

export function DashboardPage() {
  const { session } = useSession();
  const { go } = useRoute();
  const meta = useMeta();
  const [q, setQ] = useState('');
  const [state, setState] = useState('');
  const [milestone, setMilestone] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const query = useMemo(() => {
    const params = new URLSearchParams();
    if (q.trim()) params.set('q', q.trim());
    if (state) params.set('state', state);
    if (milestone) params.set('milestone', milestone);
    const text = params.toString();
    return text ? `/api/packets?${text}` : '/api/packets';
  }, [q, state, milestone]);

  useEffect(() => {
    let live = true;
    setLoading(true);
    api(query, { session }).then(
      (result) => {
        if (!live) return;
        setData(result);
        setError('');
        setLoading(false);
      },
      (err) => {
        if (!live) return;
        setError(err.message);
        setLoading(false);
      }
    );
    return () => {
      live = false;
    };
  }, [query, session.role, session.actor]);

  const title =
    session.role === 'contractor'
      ? 'Property packets'
        : session.role === 'homeowner'
        ? 'Homeowner view'
        : 'Packets shared with you';

  return (
    <>
      <div className="page-head">
        <p className="kicker">{meta.roles.find((role) => role.id === session.role)?.label}</p>
        <div className="page-head-row">
          <h1>{title}</h1>
          {session.role === 'contractor' ? (
            <button className="btn btn-primary" type="button" onClick={() => go('/packets/new')}>
              New property packet
            </button>
          ) : null}
        </div>
        <p className="lede">{data?.scope_note}</p>
      </div>

      {session.role === 'contractor' ? (
        <ol className="howto">
          <li>
            <strong>Inspection.</strong> Record slopes, metals, flashing, moisture, photos, and the reports you already have.
          </li>
          <li>
            <strong>Homeowner Packet Ready.</strong> Share the homeowner link. The homeowner decides what happens next.
          </li>
          <li>
            <strong>Pro Authorized.</strong> This appears only after the homeowner grants read-only access.
          </li>
          <li>
            <strong>In Review and Resolved.</strong> The professional the homeowner authorized updates the file.
          </li>
        </ol>
      ) : null}

      <div className="filters">
        <label className="field grow">
          <span>Search</span>
          <input
            value={q}
            placeholder="Address, homeowner, city, or id"
            onChange={(event) => setQ(event.target.value)}
          />
        </label>
        <label className="field">
          <span>State</span>
          <select value={state} onChange={(event) => setState(event.target.value)}>
            <option value="">All states</option>
            {meta.states.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Milestone</span>
          <select value={milestone} onChange={(event) => setMilestone(event.target.value)}>
            <option value="">All milestones</option>
            {meta.milestones.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <ErrorNote>{error}</ErrorNote>
      {loading ? <p className="muted">Loading packets…</p> : null}
      {!loading && data && data.packets.length === 0 ? (
        <div className="empty">
          <h2>No packets in this view</h2>
          {session.role === 'contractor' ? (
            <p>Create a property packet, or send one in from a CRM webhook.</p>
          ) : session.role === 'homeowner' ? (
            <p>Open the share link from your contractor, or switch back to the contractor role to see the demo files.</p>
          ) : (
            <p>
              Nothing has been granted to a {meta.roles.find((role) => role.id === session.role)?.label.toLowerCase()} yet.
              ClaimPacket does not keep a contractor lead pool. A packet shows up here only after a homeowner grants access.
            </p>
          )}
        </div>
      ) : null}

      <div className="packet-grid">
        {(data?.packets || []).map((packet) => (
          <article key={packet.id} className="packet-card">
            <div className="card-top">
              {packet.is_sample ? <span className="sample-flag">Sample</span> : <span className="sample-flag live">Workspace</span>}
              <span className="state-pill">{packet.state}</span>
            </div>
            <h2>{packet.address}</h2>
            <p className="muted">
              {packet.city}, {packet.state_name} {packet.postal}
            </p>
            <p className="owner-line">{packet.homeowner_name}</p>
            <p className="chips">
              <span>{packet.carrier_response_label}</span>
              <span>Loss {formatDay(packet.date_of_loss)}</span>
            </p>
            {session.role === 'contractor' ? (
              <ProgressTimeline progress={packet.progress} compact />
            ) : (
              <MiniRail current={packet.milestone} label={packet.milestone_label} />
            )}
            {session.role === 'contractor' ? (
              <p className="progress">
                Checklist {packet.checklist_reviewed} of {packet.checklist_total} reviewed
              </p>
            ) : null}
            {packet.grants?.length ? (
              <ul className="grant-mini">
                {packet.grants.map((grant) => (
                  <li key={`${grant.role}-${grant.display_name}-${grant.granted_at}`}>
                    {grant.role_label}: {grant.display_name}
                    {grant.role === 'appraiser' && !grant.attested_at ? ' · attestation pending' : ''}
                  </li>
                ))}
              </ul>
            ) : null}
            <button className="btn btn-primary" type="button" onClick={() => go(`/packets/${packet.id}`)}>
              Open packet
            </button>
          </article>
        ))}
      </div>
    </>
  );
}
