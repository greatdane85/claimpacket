import { useEffect, useRef } from 'react';
import { formatWhen } from './format.js';
import { useMeta, useRoute, useSession } from './session.jsx';

export function Shell({ children }) {
  const { session, setRole, setActor, identity } = useSession();
  const { go, path } = useRoute();
  const meta = useMeta();
  const homeownerScreen = session.role === 'homeowner' || path.startsWith('/h/');
  const privateHomeownerLink = path.startsWith('/h/');

  return (
    <div className={privateHomeownerLink ? 'app homeowner-app' : 'app'}>
      <a className="skip" href="#content">
        Skip to content
      </a>
      <header className="topbar">
        <button className="brand" type="button" onClick={() => go('/')}>
          <BrandMark />
          <span>
            <strong>ClaimPacket</strong>
            <small>TX · FL · MS · LA · AL</small>
          </span>
        </button>
        <nav className="nav" aria-label="Primary">
          <button type="button" className={path === '/' ? 'on' : ''} onClick={() => go('/')}>
            Packets
          </button>
          {homeownerScreen
            ? null
            : [
                ['/bridge', 'CRM bridge'],
              ].map(([href, label]) => (
                <button key={href} type="button" className={path === href ? 'on' : ''} onClick={() => go(href)}>
                  {label}
                </button>
              ))}
        </nav>
      </header>
      <div className="rolebar">
        <label>
          <span>View as</span>
          <select value={session.role} onChange={(event) => setRole(event.target.value)} aria-label="Role">
            {meta.roles.map((role) => (
              <option key={role.id} value={role.id}>
                {role.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Name on the log</span>
          <input
            value={session.actor}
            maxLength={80}
            onChange={(event) => setActor(event.target.value)}
            aria-label="Name on the activity log"
          />
        </label>
        {identity ? (
          <p className="identity-pill">
            Signed in as {identity.name || identity.email}
            {identity.email && identity.name ? ` · ${identity.email}` : ''}
          </p>
        ) : null}
        <p className="role-note">No password. Switch roles to walk every side of a handoff.</p>
      </div>
      <main id="content" className="wrap">
        {children}
      </main>
      <footer className="footer">
        <p>{meta.product_line}</p>
        <p>Directory names are sample listings for the demo. They are not referrals and not endorsements.</p>
      </footer>
    </div>
  );
}

export function BrandMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 48 48" aria-hidden="true">
      <rect width="48" height="48" rx="8" fill="#143246" />
      <path d="M8 22 L24 10 L40 22" fill="none" stroke="#e7c2a4" strokeWidth="2.4" />
      <path d="M14 22 H34 V36 H14 Z" fill="#f4efe6" />
      <path d="M14 28 H34" stroke="#143246" strokeWidth="1.4" />
    </svg>
  );
}

export function MilestoneRail({ current }) {
  const meta = useMeta();
  const index = meta.milestones.findIndex((item) => item.id === current);
  return (
    <ol className="rail" aria-label="Milestone">
      {meta.milestones.map((item, itemIndex) => {
        const state = itemIndex < index ? 'done' : itemIndex === index ? 'current' : '';
        return (
          <li key={item.id} className={state}>
            <span>{itemIndex + 1}</span>
            <em>{item.label}</em>
          </li>
        );
      })}
    </ol>
  );
}

export function MiniRail({ current, label }) {
  const meta = useMeta();
  const index = meta.milestones.findIndex((item) => item.id === current);
  return (
    <p className="mini-rail">
      <span aria-hidden="true">
        {meta.milestones.map((item, itemIndex) => (
          <i key={item.id} className={itemIndex <= index ? 'on' : ''} />
        ))}
      </span>
      <em>{label}</em>
    </p>
  );
}

export function ProgressTimeline({ progress, compact = false }) {
  const steps = progress?.steps || [];
  if (!steps.length) return null;
  const escalated = steps.find((step) => step.key === 'escalated' && step.done);
  return (
    <div className={compact ? 'progress-card compact' : 'progress-card'}>
      <p className="kicker">Homeowner progress</p>
      <ol className="progress-timeline" aria-label="Homeowner progress">
        {steps.map((step) => (
          <li key={step.key} className={step.state || (step.done ? 'done' : '')}>
            <span>{step.n}</span>
            <div>
              <strong>{step.label}</strong>
              {step.done && step.at ? <time dateTime={step.at}>{formatWhen(step.at)}</time> : null}
              {step.detail ? <em>{step.detail}</em> : null}
              {(step.shares || []).map((share) => (
                <em key={`${share.role}-${share.granted_at}`}>
                  {share.role_label}
                  {share.display_name ? ` · ${share.display_name}` : ''} · {formatWhen(share.granted_at)} · {share.status}
                </em>
              ))}
            </div>
          </li>
        ))}
      </ol>
      {escalated ? <p className="hint">{progress.privacy_note}</p> : null}
    </div>
  );
}

export function Field({ label, children, hint }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint ? <small>{hint}</small> : null}
    </label>
  );
}

export function Modal({ open, title, children, onClose, className = '' }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return undefined;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
    return undefined;
  }, [open]);

  return (
    <dialog
      ref={ref}
      className={`modal ${className}`.trim()}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="modal-head">
        <h2>{title}</h2>
        <button className="btn btn-ghost btn-small" type="button" onClick={onClose}>
          Close
        </button>
      </div>
      {children}
    </dialog>
  );
}

export function ErrorNote({ children }) {
  if (!children) return null;
  return (
    <p className="form-error" role="alert">
      {children}
    </p>
  );
}

export function CopyLine({ label, value }) {
  return (
    <div className="copy-row">
      <span>{label}</span>
      <input readOnly value={value} onFocus={(event) => event.target.select()} />
      <button
        type="button"
        className="btn btn-small btn-ghost"
        onClick={() => navigator.clipboard.writeText(value).catch(() => {})}
      >
        Copy
      </button>
    </div>
  );
}
