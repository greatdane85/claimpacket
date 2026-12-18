import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { formatWhen } from '../format.js';
import { useRoute, useSession } from '../session.jsx';
import { ErrorNote } from '../ui.jsx';

const SAMPLE = {
  address: '1200 Congress Ave',
  city: 'Austin',
  state: 'TX',
  postal: '78701',
  homeowner_name: 'Sample Homeowner',
  homeowner_email: 'homeowner.sample@example.com',
  homeowner_phone: '(512) 555-0100',
  date_of_loss: '2026-11-02',
  carrier_name: 'Sample Carrier',
  carrier_response: 'Pending',
  crm_source: 'JobNimbus',
  crm_job_id: 'JOB-1001',
};

export function BridgePage() {
  const { session } = useSession();
  const { go } = useRoute();
  const [bridge, setBridge] = useState(null);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ outbound_url: '', outbound_enabled: false, inbound_secret: '' });

  useEffect(() => {
    if (session.role !== 'contractor') return undefined;
    let live = true;
    api('/api/bridge', { session }).then(
      (result) => {
        if (!live) return;
        setBridge(result);
        setForm({
          outbound_url: result.outbound_url || '',
          outbound_enabled: !!result.outbound_enabled,
          inbound_secret: result.inbound_secret || '',
        });
      },
      (err) => {
        if (live) setError(err.message);
      }
    );
    return () => {
      live = false;
    };
  }, [session.role, session.actor]);

  if (session.role !== 'contractor') {
    return (
      <section className="page-head">
        <p className="kicker">CRM bridge</p>
        <h1>The bridge sits in the contractor workspace.</h1>
        <p className="lede">Switch the role to Contractor to copy the webhook, send a test, and read the extension install steps.</p>
        <button className="btn btn-primary" type="button" onClick={() => go('/')}>
          Back to packets
        </button>
      </section>
    );
  }

  const origin = window.location.origin;
  const inbound = bridge?.inbound_url || `${origin}/api/webhooks/crm/packet`;
  const secretHeader = form.inbound_secret ? ` \\\n  -H "X-ClaimPacket-Webhook-Secret: ${form.inbound_secret}"` : '';
  const curl = `curl -X POST "${inbound}" \\\n  -H "content-type: application/json"${secretHeader} \\\n  -d '${JSON.stringify(SAMPLE, null, 2)}'`;

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setBanner('');
    try {
      const result = await api('/api/bridge', { method: 'PUT', session, body: form });
      setBridge(result);
      setBanner('Bridge settings saved.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function testWebhook() {
    setBusy(true);
    setError('');
    setBanner('');
    try {
      const result = await api('/api/bridge/test', { method: 'POST', session, body: {} });
      setBridge(result);
      setBanner(result.outbound?.ok ? `Test delivered (${result.outbound.status}).` : result.outbound?.detail || 'Test did not deliver.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="page-head">
        <p className="kicker">Any CRM</p>
        <h1>Integrations and webhooks</h1>
        <p className="lede">
          AccuLynx, JobNimbus, Leap, HubSpot, or a Zap can open a packet when a job hits a stage. Milestone changes can post back. No per-claim fee sits on this bridge.
        </p>
      </div>
      {banner ? <p className="status-ok" role="status">{banner}</p> : null}
      <ErrorNote>{error}</ErrorNote>

      <section className="section">
        <h2>Inbound webhook</h2>
        <p className="hint">
          POST a job here and ClaimPacket creates a packet at Inspection. Send the same <code>crm_source</code> and <code>crm_job_id</code> again and the original packet is returned.
        </p>
        <label className="field">
          <span>Endpoint</span>
          <input readOnly value={inbound} onFocus={(event) => event.target.select()} />
        </label>
        <h3>cURL</h3>
        <pre className="code">{curl}</pre>
        <button className="btn btn-ghost btn-small" type="button" onClick={() => navigator.clipboard.writeText(curl).catch(() => {})}>
          Copy cURL
        </button>
        <h3>Zapier</h3>
        <p>Use Webhooks by Zapier → POST. URL is the endpoint above. Payload type JSON. Map your job fields onto the keys in the sample. Set <code>carrier_response</code> to Pending, Partial Payment, or Full Denial.</p>
        <h3>Make</h3>
        <p>Use the HTTP module → Make a request → POST → JSON body with the same keys. A 201 response includes <code>share_url</code> and <code>drop_address</code>.</p>
      </section>

      <form className="section" onSubmit={save}>
        <h2>Outbound webhook</h2>
        <p className="hint">When a milestone changes, ClaimPacket POSTs the packet id, address, state, and new milestone to this URL.</p>
        <label className="field">
          <span>Webhook URL</span>
          <input
            value={form.outbound_url}
            placeholder="https://hooks.zapier.com/hooks/catch/…"
            onChange={(event) => setForm({ ...form, outbound_url: event.target.value })}
          />
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={form.outbound_enabled}
            onChange={(event) => setForm({ ...form, outbound_enabled: event.target.checked })}
          />
          Post milestone changes to this URL
        </label>
        <label className="field">
          <span>Inbound secret (optional)</span>
          <input
            value={form.inbound_secret}
            onChange={(event) => setForm({ ...form, inbound_secret: event.target.value })}
            placeholder="Leave blank to accept open demo posts"
          />
        </label>
        <div className="actions">
          <button className="btn btn-primary" type="submit" disabled={busy}>
            Save bridge
          </button>
          <button className="btn btn-ghost" type="button" disabled={busy || !form.outbound_url} onClick={testWebhook}>
            Send test
          </button>
        </div>
      </form>

      <section className="section">
        <h2>Recent webhook events</h2>
        {bridge?.events?.length ? (
          <ul className="log">
            {bridge.events.map((event) => (
              <li key={event.id}>
                <time dateTime={event.created_at}>{formatWhen(event.created_at)}</time>
                <strong>
                  {event.direction} · {event.event_type} · {event.status}
                </strong>
                <p>{event.detail}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">{bridge ? 'No webhook events yet.' : 'Loading…'}</p>
        )}
      </section>

      <section className="section">
        <h2>Chrome extension</h2>
        <p className="hint">
          The companion sidebar lives in the <code>extension</code> folder of this repo. It reads a property address on a CRM tab and opens or creates the matching ClaimPacket file.
        </p>
        <ol className="install-steps">
          <li>Open Chrome and go to <code>chrome://extensions</code>.</li>
          <li>Turn on Developer mode.</li>
          <li>Choose Load unpacked.</li>
          <li>Select the <code>extension</code> directory from the ClaimPacket project.</li>
          <li>Pin ClaimPacket, open a CRM job, and open the side panel from the toolbar button.</li>
          <li>
            Set the app URL in the panel to <code>{origin}</code> if it is not already filled in.
          </li>
        </ol>
      </section>
    </>
  );
}
