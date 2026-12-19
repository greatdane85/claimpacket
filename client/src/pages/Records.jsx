import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { formatDay, formatWhen } from '../format.js';
import { ErrorNote } from '../ui.jsx';

function formatSquares(value) {
  if (value == null || value === '') return '—';
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  return `${number.toFixed(1)} sq`;
}

function formatMoney(value) {
  if (value == null || value === '') return '—';
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  return number.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}

function formatSqGap(value) {
  if (value == null) return '—';
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  const sign = number > 0 ? '+' : number < 0 ? '−' : '';
  return `${sign}${Math.abs(number).toFixed(1)} sq`;
}

function formatMoneyGap(value) {
  if (value == null) return '—';
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  const abs = Math.abs(number).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
  if (number < 0) return `−${abs}`;
  if (number > 0) return `+${abs}`;
  return abs;
}

function formatFeet(value) {
  if (value == null || value === '') return '—';
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  return `${number.toLocaleString('en-US')} ft`;
}

function Gap({ value, money = false }) {
  if (value == null || value === '') return <strong className="gap-pill pending">—</strong>;
  const text = money ? formatMoneyGap(value) : formatSqGap(value);
  const apart = Number(value) !== 0;
  return <strong className={apart ? 'gap-pill apart' : 'gap-pill zero'}>{text}</strong>;
}

function AutoBadge({ block }) {
  if (!block?.auto || !block.source) return null;
  return <p className="auto-badge">Auto-pulled from {block.source}</p>;
}

function autoSourceCount(comparison) {
  return [comparison?.measurement, comparison?.contractor, comparison?.carrier].filter((block) => block?.auto && block?.source).length;
}

function sourceNames(comparison) {
  return [comparison?.measurement, comparison?.contractor, comparison?.carrier].map((block) => block?.source).filter(Boolean);
}

function flagGaps(flagList, contractor, carrier) {
  return flagList.filter((flag) => {
    const left = contractor?.flags?.[flag.id];
    const right = carrier?.flags?.[flag.id];
    return (left === true || left === false) && (right === true || right === false) && left !== right;
  });
}

function FlagMark({ value }) {
  if (value === true) return <span className="mark-yes">Listed</span>;
  if (value === false) return <span className="mark-no">Not listed</span>;
  return <span className="muted">—</span>;
}

export function ComparisonCard({ detail, meta }) {
  const comparison = detail.comparison;
  if (!comparison) return null;
  const { measurement, contractor, carrier } = comparison;
  const deltas = detail.deltas || {};
  const flags = meta?.scope_flags;
  const flagList = flags || [
    { id: 'drip_edge', label: 'Drip edge' },
    { id: 'ice_water', label: 'Ice & water' },
    { id: 'starter', label: 'Starter' },
    { id: 'ridge_cap', label: 'Ridge cap' },
    { id: 'steep_high', label: 'Steep / high' },
    { id: 'overhead_profit', label: 'O&P' },
  ];
  const measureName = measurement.report_label || 'Measurement';

  return (
    <section className="section comparison-card">
      <h2>Estimate & measurement comparison</h2>
      <p className="hint">A gap is the difference between the figures on this packet.</p>
      {autoSourceCount(comparison) ? (
        <p className="hint micro">Auto-pulled from {autoSourceCount(comparison)} PDF{autoSourceCount(comparison) === 1 ? '' : 's'}.</p>
      ) : null}

      <h3>Squares</h3>
      <div className="metric-grid cols-3">
        <div className="metric">
          <span>{measureName}</span>
          <strong>{formatSquares(measurement.squares)}</strong>
          <small>{measurement.pitch ? `Pitch ${measurement.pitch}` : 'Pitch —'}</small>
          <small>{measurement.waste_pct != null ? `Waste ${measurement.waste_pct}%` : 'Waste —'}</small>
        </div>
        <div className="metric">
          <span>Contractor</span>
          <strong>{formatSquares(contractor.squares)}</strong>
          <small>{contractor.waste_pct != null ? `Waste ${contractor.waste_pct}%` : 'Waste —'}</small>
        </div>
        <div className="metric">
          <span>Carrier</span>
          <strong>{formatSquares(carrier.squares)}</strong>
          <small>Squares allowed</small>
        </div>
      </div>
      <p className="gap-line">
        <span>Carrier − measurement</span>
        <Gap value={deltas.squares_carrier_vs_measurement} />
      </p>
      <p className="gap-line">
        <span>Contractor − measurement</span>
        <Gap value={deltas.squares_contractor_vs_measurement} />
      </p>

      <h3>RCV / estimate total</h3>
      <div className="metric-grid cols-2">
        <div className="metric">
          <span>Contractor RCV</span>
          <strong>{formatMoney(contractor.rcv)}</strong>
        </div>
        <div className="metric">
          <span>Carrier RCV</span>
          <strong>{formatMoney(carrier.rcv)}</strong>
        </div>
      </div>
      <p className="gap-line">
        <span>Carrier RCV − contractor RCV</span>
        <Gap value={deltas.rcv_carrier_vs_contractor} money />
      </p>

      <h3>Carrier breakdown</h3>
      <dl className="facts">
        <div>
          <dt>Carrier RCV</dt>
          <dd>{formatMoney(carrier.rcv)}</dd>
        </div>
        <div>
          <dt>Recoverable depreciation</dt>
          <dd>{formatMoney(carrier.recoverable_depreciation)}</dd>
        </div>
        <div>
          <dt>Non-recoverable depreciation</dt>
          <dd>{formatMoney(carrier.non_recoverable_depreciation)}</dd>
        </div>
        <div>
          <dt>Deductible</dt>
          <dd>{formatMoney(carrier.deductible)}</dd>
        </div>
        <div>
          <dt>Net ACV</dt>
          <dd>{formatMoney(carrier.acv)}</dd>
        </div>
      </dl>

      <h3>Key line items</h3>
      <ul className="flag-list">
        <li className="flag-head">
          <span>Line item</span>
          <span>Estimate</span>
          <span>Carrier</span>
        </li>
        {flagList.map((flag) => {
          const left = contractor.flags?.[flag.id];
          const right = carrier.flags?.[flag.id];
          const gap = (left === true || left === false) && (right === true || right === false) && left !== right;
          return (
            <li key={flag.id}>
              <span>
                {flag.label}
                {gap ? <em className="gap-note">Gap</em> : null}
              </span>
              <FlagMark value={left} />
              <FlagMark value={right} />
            </li>
          );
        })}
      </ul>

      <details className="measure-more">
        <summary>Measurement lengths</summary>
        <dl className="facts">
          <div>
            <dt>Ridge</dt>
            <dd>{formatFeet(measurement.ridge_lf)}</dd>
          </div>
          <div>
            <dt>Hip</dt>
            <dd>{formatFeet(measurement.hip_lf)}</dd>
          </div>
          <div>
            <dt>Valley</dt>
            <dd>{formatFeet(measurement.valley_lf)}</dd>
          </div>
          <div>
            <dt>Eave</dt>
            <dd>{formatFeet(measurement.eave_lf)}</dd>
          </div>
          <div>
            <dt>Rake</dt>
            <dd>{formatFeet(measurement.rake_lf)}</dd>
          </div>
        </dl>
      </details>
      <p className="disclaimer micro">{detail.comparison_disclaimer}</p>
    </section>
  );
}

export function HomeownerComparison({ detail, meta }) {
  const comparison = detail.comparison;
  if (!comparison) return <p className="muted">No comparison figures on this packet yet.</p>;
  const { measurement, contractor, carrier } = comparison;
  const deltas = detail.deltas || {};
  const flagList = meta?.scope_flags || [
    { id: 'drip_edge', label: 'Drip edge' },
    { id: 'ice_water', label: 'Ice & water' },
    { id: 'starter', label: 'Starter' },
    { id: 'ridge_cap', label: 'Ridge cap' },
    { id: 'steep_high', label: 'Steep / high' },
    { id: 'overhead_profit', label: 'O&P' },
  ];
  const gaps = flagGaps(flagList, contractor, carrier);
  const comparedFlags = flagList.filter((flag) => {
    const left = contractor?.flags?.[flag.id];
    const right = carrier?.flags?.[flag.id];
    return (left === true || left === false) && (right === true || right === false);
  });
  const sources = sourceNames(comparison);
  const measured = formatSquares(measurement.squares);
  const allowed = formatSquares(carrier.squares);
  const contractorMoney = formatMoney(contractor.rcv);
  const insurerMoney = formatMoney(carrier.rcv);

  return (
    <div className="sum-card">
      <div className="sum-row">
        <div>
          <span>Roof size</span>
          <strong>
            {measured} measured vs {allowed} allowed
          </strong>
        </div>
        <Gap value={deltas.squares_carrier_vs_measurement} />
      </div>
      <div className="sum-row">
        <div>
          <span>Repair total</span>
          <strong>
            {contractorMoney} contractor vs {insurerMoney} insurer
          </strong>
        </div>
        <Gap value={deltas.rcv_carrier_vs_contractor} money />
      </div>
      <div className="sum-row">
        <div>
          <span>Missing items</span>
          <strong>
            {comparedFlags.length
              ? gaps.length
                ? `${gaps.length} gap${gaps.length === 1 ? '' : 's'} (${gaps.map((flag) => flag.label).join(', ')})`
                : 'None'
              : 'Not compared yet'}
          </strong>
        </div>
      </div>
      <details className="sum-more">
        <summary>See full breakdown</summary>
        <h3>Carrier breakdown</h3>
        <dl className="facts">
          <div>
            <dt>Carrier RCV</dt>
            <dd>{formatMoney(carrier.rcv)}</dd>
          </div>
          <div>
            <dt>Recoverable depreciation</dt>
            <dd>{formatMoney(carrier.recoverable_depreciation)}</dd>
          </div>
          <div>
            <dt>Non-recoverable depreciation</dt>
            <dd>{formatMoney(carrier.non_recoverable_depreciation)}</dd>
          </div>
          <div>
            <dt>Deductible</dt>
            <dd>{formatMoney(carrier.deductible)}</dd>
          </div>
          <div>
            <dt>Net ACV</dt>
            <dd>{formatMoney(carrier.acv)}</dd>
          </div>
        </dl>
        <h3>Key line items</h3>
        <ul className="flag-list">
          <li className="flag-head">
            <span>Line item</span>
            <span>Estimate</span>
            <span>Carrier</span>
          </li>
          {flagList.map((flag) => {
            const left = contractor.flags?.[flag.id];
            const right = carrier.flags?.[flag.id];
            const gap = (left === true || left === false) && (right === true || right === false) && left !== right;
            return (
              <li key={flag.id}>
                <span>
                  {flag.label}
                  {gap ? <em className="gap-note">Gap</em> : null}
                </span>
                <FlagMark value={left} />
                <FlagMark value={right} />
              </li>
            );
          })}
        </ul>
        {sources.length ? <p className="hint micro">Sources: {sources.join(' · ')}</p> : null}
        <p className="disclaimer micro">{detail.comparison_disclaimer}</p>
      </details>
    </div>
  );
}

function numberOrNull(value) {
  if (value === '' || value == null) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

const MEASURE_NUMBERS = ['squares', 'ridge_lf', 'hip_lf', 'valley_lf', 'eave_lf', 'rake_lf', 'waste_pct'];
const CONTRACTOR_NUMBERS = ['rcv', 'squares', 'waste_pct'];
const CARRIER_NUMBERS = ['rcv', 'acv', 'deductible', 'recoverable_depreciation', 'non_recoverable_depreciation', 'squares'];

function packNumbers(block, keys) {
  const next = { ...block };
  for (const key of keys) next[key] = numberOrNull(next[key]);
  return next;
}

export function ComparisonEditor({ detail, session, meta, onSaved }) {
  const [form, setForm] = useState(detail.comparison);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setForm(detail.comparison);
  }, [detail.packet.updated_at, detail.comparison]);

  function setBlock(block, key, value) {
    setForm((current) => ({ ...current, [block]: { ...current[block], [key]: value } }));
  }

  function setFlag(block, key, value) {
    setForm((current) => ({
      ...current,
      [block]: {
        ...current[block],
        flags: { ...current[block].flags, [key]: value === '' ? null : value === 'true' },
      },
    }));
  }

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const body = {
        measurement: packNumbers(form.measurement, MEASURE_NUMBERS),
        contractor: packNumbers(form.contractor, CONTRACTOR_NUMBERS),
        carrier: packNumbers(form.carrier, CARRIER_NUMBERS),
      };
      const result = await api(`/api/packets/${detail.packet.id}/comparison`, { method: 'PUT', session, body });
      onSaved(result, 'Comparison figures saved.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="stack" onSubmit={save}>
      <section className="section">
        <h2>Measurement report</h2>
        <AutoBadge block={form.measurement} />
        <div className="form-grid">
          <NumberField label="Total squares" value={form.measurement.squares} onChange={(value) => setBlock('measurement', 'squares', value)} />
          <TextField label="Predominant pitch" value={form.measurement.pitch} onChange={(value) => setBlock('measurement', 'pitch', value)} placeholder="6/12" />
          <NumberField label="Ridge (ft)" value={form.measurement.ridge_lf} onChange={(value) => setBlock('measurement', 'ridge_lf', value)} />
          <NumberField label="Hip (ft)" value={form.measurement.hip_lf} onChange={(value) => setBlock('measurement', 'hip_lf', value)} />
          <NumberField label="Valley (ft)" value={form.measurement.valley_lf} onChange={(value) => setBlock('measurement', 'valley_lf', value)} />
          <NumberField label="Eave (ft)" value={form.measurement.eave_lf} onChange={(value) => setBlock('measurement', 'eave_lf', value)} />
          <NumberField label="Rake (ft)" value={form.measurement.rake_lf} onChange={(value) => setBlock('measurement', 'rake_lf', value)} />
          <NumberField label="Waste %" value={form.measurement.waste_pct} onChange={(value) => setBlock('measurement', 'waste_pct', value)} />
        </div>
      </section>
      <section className="section">
        <h2>Contractor estimate</h2>
        <AutoBadge block={form.contractor} />
        <div className="form-grid">
          <NumberField label="Total RCV" value={form.contractor.rcv} onChange={(value) => setBlock('contractor', 'rcv', value)} />
          <NumberField label="Roof squares" value={form.contractor.squares} onChange={(value) => setBlock('contractor', 'squares', value)} />
          <NumberField label="Waste %" value={form.contractor.waste_pct} onChange={(value) => setBlock('contractor', 'waste_pct', value)} />
        </div>
        <FlagFields flags={meta.scope_flags} values={form.contractor.flags} onChange={(key, value) => setFlag('contractor', key, value)} />
      </section>
      <section className="section">
        <h2>Carrier estimate</h2>
        <AutoBadge block={form.carrier} />
        <div className="form-grid">
          <NumberField label="Carrier RCV" value={form.carrier.rcv} onChange={(value) => setBlock('carrier', 'rcv', value)} />
          <NumberField label="Net ACV" value={form.carrier.acv} onChange={(value) => setBlock('carrier', 'acv', value)} />
          <NumberField label="Deductible" value={form.carrier.deductible} onChange={(value) => setBlock('carrier', 'deductible', value)} />
          <NumberField label="Recoverable depreciation" value={form.carrier.recoverable_depreciation} onChange={(value) => setBlock('carrier', 'recoverable_depreciation', value)} />
          <NumberField label="Non-recoverable depreciation" value={form.carrier.non_recoverable_depreciation} onChange={(value) => setBlock('carrier', 'non_recoverable_depreciation', value)} />
          <NumberField label="Squares allowed" value={form.carrier.squares} onChange={(value) => setBlock('carrier', 'squares', value)} />
        </div>
        <FlagFields flags={meta.scope_flags} values={form.carrier.flags} onChange={(key, value) => setFlag('carrier', key, value)} />
      </section>
      <ErrorNote>{error}</ErrorNote>
      <button className="btn btn-primary" type="submit" disabled={busy}>
        {busy ? 'Saving…' : 'Save figures'}
      </button>
    </form>
  );
}

function NumberField({ label, value, onChange }) {
  return (
    <label className="field">
      <span>{label}</span>
      <input inputMode="decimal" value={value ?? ''} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

function TextField({ label, value, onChange, placeholder }) {
  return (
    <label className="field">
      <span>{label}</span>
      <input value={value || ''} placeholder={placeholder || ''} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

function FlagFields({ flags, values, onChange }) {
  return (
    <div className="form-grid">
      {(flags || []).map((flag) => {
        const current = values?.[flag.id];
        const selected = current === true ? 'true' : current === false ? 'false' : '';
        return (
          <label key={flag.id} className="field">
            <span>{flag.label}</span>
            <select value={selected} onChange={(event) => onChange(flag.id, event.target.value)}>
              <option value="">Not stated</option>
              <option value="true">Listed</option>
              <option value="false">Not listed</option>
            </select>
          </label>
        );
      })}
    </div>
  );
}

export function InsuranceDesk({ detail, session, meta, onSaved, kinds, title, hint, collapsed = false }) {
  const options = kinds || meta.insurance_doc_kinds || [];
  const optionKey = options.join('|');
  const [kind, setKind] = useState(options[0] || 'policy_dec');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!optionKey.split('|').filter(Boolean).includes(kind)) setKind(optionKey.split('|').filter(Boolean)[0] || 'policy_dec');
  }, [kind, optionKey]);
  const documents = detail.documents.filter((doc) => options.includes(doc.kind));

  async function onDoc(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('kind', kind);
      const result = await api(`/api/packets/${detail.packet.id}/documents`, { method: 'POST', form, session });
      const pulled = ['carrier_estimate', 'estimate', 'eagleview', 'hover', 'roofr', 'measurement_report'].includes(kind);
      onSaved(result, pulled ? 'File added. Readable figures were copied onto the comparison when the PDF contained them.' : 'File added.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const form = (
    <>
      {hint ? <p className="hint">{hint}</p> : null}
      <label className="field">
        <span>Document type</span>
        <select value={kind} onChange={(event) => setKind(event.target.value)}>
          {options.map((key) => (
            <option key={key} value={key}>
              {meta.doc_kinds[key] || key}
            </option>
          ))}
        </select>
      </label>
      <label className="file-btn">
        Upload file
        <input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.gif,.txt,.doc,.docx" disabled={busy} onChange={onDoc} />
      </label>
      <ErrorNote>{error}</ErrorNote>
    </>
  );

  if (collapsed) {
    return (
      <details className="fold">
        <summary>{title || '+ Upload insurance doc'}</summary>
        {form}
      </details>
    );
  }

  return (
    <section className="section">
      <h2>{title || 'Insurance documents'}</h2>
      {documents.length ? (
        <ul className="file-list">
          {documents.map((doc) => (
            <li key={doc.id}>
              <a href={doc.url}>{doc.original_name}</a>
              <span>{doc.kind_label}</span>
              <span className="muted">{formatWhen(doc.created_at)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">No insurance documents yet.</p>
      )}
      <details className="fold">
        <summary>+ Upload insurance doc</summary>
        {form}
      </details>
    </section>
  );
}

export function CorrespondenceDesk({ detail, session, meta, onSaved, allowFiles = true }) {
  const [form, setForm] = useState({
    occurred_on: new Date().toISOString().slice(0, 10),
    channel: 'email',
    direction: 'from_carrier',
    sender: '',
    subject: '',
    body: '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const files = detail.documents.filter((doc) => doc.kind === 'correspondence');

  function set(key, value) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await api(`/api/packets/${detail.packet.id}/correspondence`, { method: 'POST', session, body: form });
      setForm((current) => ({ ...current, sender: '', subject: '', body: '' }));
      onSaved(result, 'Correspondence entry added.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function onFile(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      const data = new FormData();
      data.append('file', file);
      data.append('kind', 'correspondence');
      const result = await api(`/api/packets/${detail.packet.id}/documents`, { method: 'POST', form: data, session });
      onSaved(result, 'Correspondence file added.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <section className="section">
        <h2>Carrier correspondence</h2>
        <CorrespondenceList entries={detail.correspondence} />
      </section>
      {allowFiles && files.length ? (
        <section className="section">
          <h2>Letters and emails on file</h2>
          <ul className="file-list">
            {files.map((doc) => (
              <li key={doc.id}>
                <a href={doc.url}>{doc.original_name}</a>
                <span className="muted">{formatWhen(doc.created_at)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <details className="fold">
        <summary>+ Log email or letter</summary>
        <form className="stack" onSubmit={save}>
        <div className="form-grid">
          <label className="field">
            <span>Date</span>
            <input type="date" value={form.occurred_on} onChange={(event) => set('occurred_on', event.target.value)} required />
          </label>
          <label className="field">
            <span>Channel</span>
            <select value={form.channel} onChange={(event) => set('channel', event.target.value)}>
              {meta.correspondence_channels.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Direction</span>
            <select value={form.direction} onChange={(event) => set('direction', event.target.value)}>
              {meta.correspondence_directions.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Sender</span>
            <input value={form.sender} onChange={(event) => set('sender', event.target.value)} required />
          </label>
        </div>
        <label className="field">
          <span>Subject</span>
          <input value={form.subject} onChange={(event) => set('subject', event.target.value)} required />
        </label>
        <label className="field">
          <span>Message or notes</span>
          <textarea rows={5} value={form.body} onChange={(event) => set('body', event.target.value)} required />
        </label>
        <ErrorNote>{error}</ErrorNote>
        <button className="btn btn-primary" type="submit" disabled={busy}>
          {busy ? 'Saving…' : 'Add entry'}
        </button>
        </form>
        {allowFiles ? (
          <label className="file-btn">
            Upload file
            <input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.gif,.txt,.doc,.docx" disabled={busy} onChange={onFile} />
          </label>
        ) : null}
      </details>
    </div>
  );
}

export function CorrespondenceList({ entries }) {
  if (!entries?.length) return <p className="muted">No correspondence entries yet.</p>;
  return (
    <ol className="log timeline">
      {entries.map((entry) => (
        <li key={entry.id}>
          <time dateTime={entry.occurred_on}>{formatDay(entry.occurred_on)}</time>
          <strong>
            {entry.channel_label} · {entry.direction_label}
          </strong>
          <span>
            {entry.sender} — {entry.subject}
          </span>
          <p className="preserve">{entry.body}</p>
        </li>
      ))}
    </ol>
  );
}

function ShingleSide({ label, value }) {
  return (
    <div>
      <span>{label}</span>
      <strong>{value || '—'}</strong>
    </div>
  );
}

function ShingleCompareRow({ label, side }) {
  const match = side?.match;
  return (
    <div className="shingle-compare-row">
      <div className="shingle-compare-head">
        <span>{label}</span>
        {match === true ? <strong className="gap-pill zero">Match</strong> : null}
        {match === false ? <strong className="gap-pill apart">Mismatch {side.delta_label}</strong> : null}
        {match == null ? <strong className="gap-pill pending">Not compared</strong> : null}
      </div>
      <div className="shingle-compare-grid">
        <ShingleSide label="Existing shingle" value={side?.existing} />
        <ShingleSide label="ITEL suggested repair" value={side?.suggested} />
      </div>
    </div>
  );
}

export function ShingleComparison({ materials }) {
  const comparison = materials?.shingle_comparison;
  if (!comparison?.compared && !materials?.suggested_product && !materials?.suggested_exposure && !materials?.suggested_length) {
    return (
      <div className="shingle-hero">
        <div>
          <span>Existing exposure</span>
          <strong>{materials?.shingle_exposure || '—'}</strong>
        </div>
        <div>
          <span>Existing overall length</span>
          <strong>{materials?.shingle_length || '—'}</strong>
        </div>
      </div>
    );
  }
  return (
    <div className="shingle-compare">
      {materials?.suggested_product ? (
        <p className="shingle-type">
          Suggested repair shingle · {materials.suggested_product}
        </p>
      ) : (
        <p className="muted">Suggested repair shingle not recorded.</p>
      )}
      <ShingleCompareRow label="Exposure" side={comparison?.exposure} />
      <ShingleCompareRow label="Overall length" side={comparison?.length} />
      {comparison?.callout ? <p className="callout shingle-callout">{comparison.callout}</p> : null}
    </div>
  );
}

export function MaterialsCard({ detail, session, meta, onSaved, editing = false, onEdit }) {
  const materials = detail.materials || {};
  const files = detail.documents.filter((doc) => doc.kind === 'itel_report');
  const filled =
    materials.shingle_exposure ||
    materials.shingle_length ||
    materials.suggested_exposure ||
    materials.suggested_length ||
    materials.itel_report_number ||
    materials.itel_product ||
    files.length;

  return (
    <section className="section materials-card">
      <h2>ITEL & Shingle Measurements</h2>
      <p className="hint micro">{meta.materials_note}</p>
      {filled ? (
        <>
          <ShingleComparison materials={materials} />
          <p className="shingle-type">{materials.shingle_type || 'Shingle type not recorded'}</p>
          <p>
            {materials.itel_report_number ? <strong>{/^itel[\s-]/i.test(materials.itel_report_number) ? materials.itel_report_number : `ITEL ${materials.itel_report_number}`}</strong> : 'ITEL report number not recorded'}
            {materials.itel_product ? ` · ${materials.itel_product}` : ''}
          </p>
          {materials.itel_availability_label ? <p className={`avail avail-${materials.itel_availability}`}>{materials.itel_availability_label}</p> : null}
        </>
      ) : (
        <p className="muted">No shingle size or ITEL report has been recorded on this inspection.</p>
      )}
      {files.length ? (
        <ul className="file-list">
          {files.map((doc) => (
            <li key={doc.id}>
              <a href={doc.url}>{doc.original_name}</a>
              <span>{doc.kind_label}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {onEdit ? (
        <button className="btn btn-ghost" type="button" onClick={onEdit}>
          Edit on the inspection
        </button>
      ) : null}
      {editing ? (
        <details className="fold">
          <summary>Edit shingle size</summary>
          <MaterialsEditor detail={detail} session={session} meta={meta} onSaved={onSaved} />
        </details>
      ) : null}
    </section>
  );
}

function MaterialsEditor({ detail, session, meta, onSaved }) {
  const [form, setForm] = useState(detail.materials);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setForm(detail.materials);
  }, [detail.packet.updated_at, detail.materials]);

  function set(key, value) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await api(`/api/packets/${detail.packet.id}/materials`, { method: 'PUT', session, body: form });
      onSaved(result, 'Shingle measurements saved.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function onFile(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      const data = new FormData();
      data.append('file', file);
      data.append('kind', 'itel_report');
      const result = await api(`/api/packets/${detail.packet.id}/documents`, { method: 'POST', form: data, session });
      onSaved(result, 'ITEL report added.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="stack materials-form" onSubmit={save}>
      <div className="form-grid">
        <SuggestField label="Existing exposure" value={form.shingle_exposure} options={meta.shingle_exposures} listId="shingle-exposures" onChange={(value) => set('shingle_exposure', value)} />
        <SuggestField label="Existing overall length" value={form.shingle_length} options={meta.shingle_lengths} listId="shingle-lengths" onChange={(value) => set('shingle_length', value)} />
        <SuggestField label="Shingle type / sizing" value={form.shingle_type} options={meta.shingle_types} listId="shingle-types" onChange={(value) => set('shingle_type', value)} />
        <label className="field">
          <span>Suggested repair shingle</span>
          <input value={form.suggested_product || ''} onChange={(event) => set('suggested_product', event.target.value)} />
        </label>
        <SuggestField label="Suggested exposure" value={form.suggested_exposure} options={meta.shingle_exposures} listId="suggested-exposures" onChange={(value) => set('suggested_exposure', value)} />
        <SuggestField label="Suggested overall length" value={form.suggested_length} options={meta.shingle_lengths} listId="suggested-lengths" onChange={(value) => set('suggested_length', value)} />
        <label className="field">
          <span>ITEL report #</span>
          <input value={form.itel_report_number || ''} onChange={(event) => set('itel_report_number', event.target.value)} />
        </label>
        <label className="field">
          <span>Identified product / manufacturer</span>
          <input value={form.itel_product || ''} onChange={(event) => set('itel_product', event.target.value)} />
        </label>
        <label className="field">
          <span>Availability status</span>
          <select value={form.itel_availability || ''} onChange={(event) => set('itel_availability', event.target.value)}>
            <option value="">Not recorded</option>
            {meta.itel_availability.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="file-btn">
        Upload ITEL report
        <input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.gif" disabled={busy} onChange={onFile} />
      </label>
      <ErrorNote>{error}</ErrorNote>
      <button className="btn btn-primary" type="submit" disabled={busy}>
        {busy ? 'Saving…' : 'Save shingle measurements'}
      </button>
    </form>
  );
}

function SuggestField({ label, value, options, listId, onChange }) {
  return (
    <label className="field">
      <span>{label}</span>
      <input list={listId} value={value || ''} onChange={(event) => onChange(event.target.value)} />
      <datalist id={listId}>
        {(options || []).map((option) => (
          <option key={option} value={option} />
        ))}
      </datalist>
    </label>
  );
}

export function PhotoFolder({ photos }) {
  const [open, setOpen] = useState(null);
  const [expanded, setExpanded] = useState(false);
  if (!photos.length) return <p className="muted">No photos on this packet yet.</p>;
  return (
    <section className="section photo-folder">
      <div className="photo-folder-head">
        <h2>Photos ({photos.length})</h2>
        <button className="text-btn" type="button" aria-expanded={expanded} onClick={() => setExpanded((value) => !value)}>
          {expanded ? 'Collapse' : 'Expand'}
        </button>
      </div>
      <div className={expanded ? 'photo-folder-box open' : 'photo-folder-box'}>
        <div className="photo-grid">
          {photos.map((photo) => (
            <figure key={photo.id}>
              <button type="button" onClick={() => setOpen(photo)}>
                <img src={photo.url} alt={photo.caption || photo.original_name} />
                <span className="photo-tag">{photo.tag}</span>
                <span className="photo-name">{photo.caption || photo.original_name}</span>
              </button>
            </figure>
          ))}
        </div>
      </div>
      {open ? (
        <div className="lightbox" role="dialog" aria-modal="true" aria-label={open.original_name}>
          <button type="button" className="btn btn-ghost" onClick={() => setOpen(null)}>
            Close
          </button>
          <img src={open.url} alt={open.caption || open.original_name} />
          <p className="lightbox-tag">{open.tag}</p>
          {open.caption ? <p>{open.caption}</p> : null}
          <p className="lightbox-name">{open.original_name}</p>
        </div>
      ) : null}
    </section>
  );
}

export function CompactFileList({ documents, showMeta = false }) {
  return (
    <ul className="file-list dense">
      {documents.map((doc) => (
        <li key={doc.id}>
          <a href={doc.url} title={doc.original_name}>
            {doc.original_name}
          </a>
          <span className="doc-kind" title={doc.kind_label}>
            {doc.kind_label}
          </span>
          {showMeta ? (
            <span className="muted">
              {doc.uploaded_by_name} · {formatWhen(doc.created_at)}
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function DocGroup({ title, documents, empty, showMeta }) {
  if (!documents.length) {
    return (
      <p className="muted doc-empty-line">
        {title} · {empty}
      </p>
    );
  }
  return (
    <details className="fold doc-fold">
      <summary>
        <span className="doc-label">
          {title} ({documents.length})
        </span>
      </summary>
      <CompactFileList documents={documents} showMeta={showMeta} />
    </details>
  );
}

export function DocumentGroups({ documents, meta, showMeta = false }) {
  const insurance = new Set(meta?.insurance_doc_kinds || []);
  const carrierDocs = documents.filter((doc) => insurance.has(doc.kind) || doc.kind === 'correspondence');
  const reportDocs = documents.filter((doc) => !insurance.has(doc.kind) && doc.kind !== 'correspondence');
  return (
    <div className="doc-groups">
      <DocGroup title="Insurance and carrier files" documents={carrierDocs} empty="No insurance documents yet." showMeta={showMeta} />
      <DocGroup title="Reports" documents={reportDocs} empty="No other files yet." showMeta={showMeta} />
    </div>
  );
}

export function UploadDigest({ detail, meta }) {
  const letters = (detail.correspondence || []).slice(0, 3);
  return (
    <section className="section doc-folder">
      <h2>Documents</h2>
      <DocumentGroups documents={detail.documents} meta={meta} />
      {letters.length ? (
        <>
          <h3>Recent letters</h3>
          <CorrespondenceList entries={letters} />
        </>
      ) : null}
    </section>
  );
}
