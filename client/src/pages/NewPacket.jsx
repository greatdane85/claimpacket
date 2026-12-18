import { useState } from 'react';
import { api } from '../api.js';
import { useMeta, useRoute, useSession } from '../session.jsx';
import { ErrorNote, Field } from '../ui.jsx';

function initial() {
  const params = new URLSearchParams(window.location.search);
  return {
    address: params.get('address') || '',
    city: params.get('city') || '',
    state: params.get('state') || 'TX',
    postal: params.get('postal') || '',
    homeowner_name: params.get('homeowner_name') || '',
    homeowner_email: '',
    homeowner_phone: '',
    date_of_loss: '',
    carrier_name: '',
    carrier_response: 'pending',
  };
}

export function NewPacketPage() {
  const { session } = useSession();
  const { go } = useRoute();
  const meta = useMeta();
  const [form, setForm] = useState(initial);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  function set(key, value) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function onSubmit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await api('/api/packets', { method: 'POST', body: form, session });
      go(`/packets/${result.packet.id}`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  if (session.role !== 'contractor') {
    return (
      <section className="page-head">
        <p className="kicker">Contractor workspace</p>
        <h1>Packets are created from the contractor side.</h1>
        <p className="lede">Switch the role to Contractor to open a new property file. Homeowners receive a share link. Professionals see a file only after the homeowner grants access.</p>
        <button className="btn btn-primary" type="button" onClick={() => go('/')}>
          Back to packets
        </button>
      </section>
    );
  }

  return (
    <>
      <div className="page-head">
        <p className="kicker">New file</p>
        <h1>Open a property packet</h1>
        <p className="lede">
          Address, homeowner, date of loss, and the carrier’s current response. This file holds inspection facts. It does not choose a claim path.
        </p>
      </div>
      <form className="stack" onSubmit={onSubmit}>
        <fieldset>
          <legend>Property</legend>
          <Field label="Street address">
            <input value={form.address} required onChange={(event) => set('address', event.target.value)} />
          </Field>
          <div className="form-grid">
            <Field label="City">
              <input value={form.city} required onChange={(event) => set('city', event.target.value)} />
            </Field>
            <Field label="State" hint="Texas, Florida, Mississippi, Louisiana, or Alabama.">
              <select value={form.state} onChange={(event) => set('state', event.target.value)}>
                {meta.states.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Postal code">
              <input value={form.postal} inputMode="numeric" onChange={(event) => set('postal', event.target.value)} />
            </Field>
          </div>
        </fieldset>
        <fieldset>
          <legend>Homeowner</legend>
          <Field label="Name">
            <input value={form.homeowner_name} required onChange={(event) => set('homeowner_name', event.target.value)} />
          </Field>
          <div className="form-grid">
            <Field label="Email">
              <input type="email" value={form.homeowner_email} onChange={(event) => set('homeowner_email', event.target.value)} />
            </Field>
            <Field label="Phone">
              <input value={form.homeowner_phone} onChange={(event) => set('homeowner_phone', event.target.value)} />
            </Field>
          </div>
        </fieldset>
        <fieldset>
          <legend>Loss and carrier</legend>
          <div className="form-grid">
            <Field label="Date of loss">
              <input type="date" required value={form.date_of_loss} onChange={(event) => set('date_of_loss', event.target.value)} />
            </Field>
            <Field label="Carrier name">
              <input value={form.carrier_name} onChange={(event) => set('carrier_name', event.target.value)} />
            </Field>
          </div>
          <fieldset className="radios">
            <legend>Carrier response</legend>
            <p className="hint">A factual tag for what the carrier has issued. It does not choose a next step.</p>
            {meta.carrier_responses.map((item) => (
              <label key={item.id}>
                <input
                  type="radio"
                  name="carrier_response"
                  checked={form.carrier_response === item.id}
                  onChange={() => set('carrier_response', item.id)}
                />
                {item.label}
              </label>
            ))}
          </fieldset>
        </fieldset>
        <ErrorNote>{error}</ErrorNote>
        <div className="actions">
          <button className="btn btn-primary" type="submit" disabled={busy}>
            {busy ? 'Creating…' : 'Create packet'}
          </button>
          <button className="btn btn-ghost" type="button" onClick={() => go('/')}>
            Cancel
          </button>
        </div>
      </form>
    </>
  );
}
