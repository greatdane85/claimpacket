import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useRoute, useSession } from '../session.jsx';
import { ErrorNote } from '../ui.jsx';
import { SummaryBody } from './Packet.jsx';

export function PrintPage({ id }) {
  const { session } = useSession();
  const { go } = useRoute();
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    api(`/api/packets/${id}`, { session }).then(
      (result) => {
        if (live) setDetail(result);
      },
      (err) => {
        if (live) setError(err.message);
      }
    );
    return () => {
      live = false;
    };
  }, [id, session.role, session.actor]);

  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!detail) return <p className="muted">Preparing the printable packet…</p>;

  return (
    <article className="print-page">
      <div className="actions no-print">
        <button className="btn btn-primary" type="button" onClick={() => window.print()}>
          Print or save as PDF
        </button>
        <button className="btn btn-ghost" type="button" onClick={() => go(`/packets/${detail.packet.id}`)}>
          Back to packet
        </button>
      </div>
      <SummaryBody
        detail={detail}
        showInternals={session.role === 'contractor' && !new URLSearchParams(window.location.search).has('plain')}
      />
    </article>
  );
}
