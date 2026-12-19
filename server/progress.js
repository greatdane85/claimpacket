import { PROGRESS_PRIVACY, milestoneLabel, roleShort } from './copy.js';

const HOMEOWNER_STAGE = ['packet_ready', 'sent_to_insurer', 'pro_authorized', 'in_review', 'resolved'];

export function buildProgress(packet, grants = []) {
  const shares = [...grants]
    .filter((grant) => grant?.granted_at)
    .sort((a, b) => String(a.granted_at).localeCompare(String(b.granted_at)))
    .map((grant) => ({
      role: grant.role,
      role_label: grant.role_label || roleShort(grant.role),
      display_name: grant.display_name || '',
      granted_at: grant.granted_at,
      status: milestoneLabel(packet.milestone),
    }));
  const sentInsurer = Boolean(packet.sent_to_insurer_at);
  const sentHomeowner = sentInsurer || HOMEOWNER_STAGE.includes(packet.milestone);
  const escalated = shares.length > 0;
  const steps = [
    { key: 'created', n: 1, label: 'Packet created', done: true, at: packet.created_at || null, detail: '', shares: [] },
    {
      key: 'sent_to_homeowner',
      n: 2,
      label: 'Sent to homeowner',
      done: sentHomeowner,
      at: sentHomeowner ? packet.sent_to_homeowner_at || null : null,
      detail: '',
      shares: [],
    },
    {
      key: 'sent_to_insurer',
      n: 3,
      label: 'Homeowner sent to insurer',
      done: sentInsurer,
      at: packet.sent_to_insurer_at || null,
      detail: '',
      shares: [],
    },
    {
      key: 'escalated',
      n: 4,
      label: 'Homeowner escalated to pro',
      done: escalated,
      at: shares[0]?.granted_at || null,
      detail: shares.map((share) => share.role_label).join(', '),
      shares,
    },
  ];
  let opened = false;
  for (const step of steps) {
    if (step.done) step.state = 'done';
    else if (!opened) {
      step.state = 'current';
      opened = true;
    } else step.state = 'waiting';
  }
  return {
    privacy_note: PROGRESS_PRIVACY,
    steps,
  };
}

export function carrierEmail({ packet, documents = [], comparison = null }) {
  const claim = String(packet.claim_number || '').trim() || '(add your claim number)';
  const address = [packet.address, packet.city, `${packet.state || ''} ${packet.postal || ''}`.trim()].filter(Boolean).join(', ');
  const files = documents.map((doc) => doc.original_name || doc.kind_label).filter(Boolean);
  const lines = [
    'Hello,',
    '',
    `I am sending documents for my property at ${address}.`,
    `Claim number: ${claim}`,
    `Date of loss: ${packet.date_of_loss || ''}`,
  ];
  if (packet.carrier_name) lines.push(`Insurance company on this packet: ${packet.carrier_name}`);
  lines.push('', 'Roof documentation on this packet:');
  if (files.length) {
    for (const name of files) lines.push(`- ${name}`);
  } else {
    lines.push('- (no files uploaded yet)');
  }
  lines.push('- Side-by-side comparison of the measurement report, the contractor estimate, and the carrier estimate, where those figures are on the packet');
  const figures = [
    ['Measurement squares', comparison?.measurement?.squares],
    ['Contractor estimate squares', comparison?.contractor?.squares],
    ['Carrier squares', comparison?.carrier?.squares],
  ].filter((row) => row[1] !== null && row[1] !== undefined && row[1] !== '');
  if (figures.length) {
    lines.push('');
    for (const [label, value] of figures) lines.push(`${label}: ${value}`);
  }
  lines.push('', 'Please add these documents and figures to the claim file.', '', packet.homeowner_name || '');
  return {
    subject: `Property documents for ${packet.address} — claim ${claim}`,
    body: lines.join('\n'),
  };
}
