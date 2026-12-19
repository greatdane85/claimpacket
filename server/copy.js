/** Neutral, state-aware copy. The server is the source of truth for the bright line. */

export const STATES = [
  { id: 'TX', name: 'Texas' },
  { id: 'FL', name: 'Florida' },
  { id: 'MS', name: 'Mississippi' },
  { id: 'LA', name: 'Louisiana' },
  { id: 'AL', name: 'Alabama' },
];

export const STATE_IDS = STATES.map((s) => s.id);

export const ROLES = [
  { id: 'contractor', label: 'Contractor', short: 'Contractor' },
  { id: 'homeowner', label: 'Homeowner', short: 'Homeowner' },
  { id: 'public_adjuster', label: 'Public Adjuster', short: 'Public adjuster' },
  { id: 'appraiser', label: 'Independent Appraiser', short: 'Independent appraiser' },
  { id: 'attorney', label: 'Property Attorney', short: 'Property attorney' },
];

export const ROLE_IDS = ROLES.map((r) => r.id);
export const PRO_ROLES = ['public_adjuster', 'appraiser', 'attorney'];

export const MILESTONES = [
  { id: 'inspection', label: 'Inspection' },
  { id: 'packet_ready', label: 'Homeowner Packet Ready' },
  { id: 'sent_to_insurer', label: 'Sent to Insurer' },
  { id: 'pro_authorized', label: 'Pro Authorized' },
  { id: 'in_review', label: 'In Review' },
  { id: 'resolved', label: 'Resolved' },
];

export const MILESTONE_IDS = MILESTONES.map((m) => m.id);

export const CARRIER_RESPONSES = [
  { id: 'pending', label: 'Pending' },
  { id: 'partial_payment', label: 'Partial Payment' },
  { id: 'full_denial', label: 'Full Denial' },
];

export const CHECKLIST = [
  {
    key: 'slopes',
    title: 'Slopes',
    prompt: 'Walk or view each slope. Note the covering, granule loss, creasing, and missing pieces.',
  },
  {
    key: 'elevations',
    title: 'Elevations',
    prompt: 'Record each elevation you could see: front, right, rear, and left.',
  },
  {
    key: 'ridge_hip',
    title: 'Ridge and hip caps',
    prompt: 'Look along ridges and hips for cracks, lift, and missing caps.',
  },
  {
    key: 'soft_metals',
    title: 'Soft metals',
    prompt: 'Check vents, pipe jacks, valley metal, drip edge, and other soft metal.',
  },
  {
    key: 'flashing',
    title: 'Flashing and penetrations',
    prompt: 'Walls, chimneys, skylights, and other places the roof is cut or joined.',
  },
  {
    key: 'interior',
    title: 'Interior moisture',
    prompt: 'Ceilings and stains the homeowner shows you. Note whether the spot was wet or dry when you saw it.',
  },
  {
    key: 'notes',
    title: 'Field notes',
    prompt: 'Access limits, weather during the visit, and anything you did not inspect.',
  },
];

export const CHECK_STATUS = [
  { id: 'open', label: 'Not reviewed' },
  { id: 'observed', label: 'Observed' },
  { id: 'concern', label: 'Concern noted' },
  { id: 'na', label: 'Not applicable' },
];

export const PHOTO_TAGS = [
  { id: 'slopes', label: 'Slopes' },
  { id: 'elevations', label: 'Elevations' },
  { id: 'ridge_hip', label: 'Ridge / hip' },
  { id: 'soft_metals', label: 'Soft metals' },
  { id: 'flashing', label: 'Flashing' },
  { id: 'interior', label: 'Interior moisture' },
  { id: 'overview', label: 'Overview' },
  { id: 'other', label: 'Other' },
];

export const DOC_KINDS = {
  eagleview: 'EagleView report',
  hover: 'Hover report',
  roofr: 'Roofr report',
  measurement_report: 'Measurement Report (EagleView / Hover / Roofr)',
  storm_report: 'Storm date-of-loss report',
  estimate: 'Contractor Estimate',
  carrier_letter: 'Carrier letter',
  policy_dec: 'Policy Declarations Page',
  carrier_estimate: 'Carrier Estimate / Scope',
  denial_letter: 'Denial or Partial Approval Letter',
  payment_summary: 'Payment / Check Summary',
  insurance_other: 'Other Insurance Document',
  correspondence: 'Carrier correspondence file',
  itel_report: 'ITEL Report',
  xactimate_pdf: 'Xactimate PDF',
  xactimate_esx: 'Xactimate ESX',
  claim_doc: 'Claim document',
  appraisal_report: 'Appraisal report',
  appraisal_award: 'Appraisal award',
  legal_status: 'Legal status update',
  other: 'Other file',
};

export const INSURANCE_DOC_KINDS = ['policy_dec', 'carrier_estimate', 'denial_letter', 'payment_summary', 'insurance_other'];

export const HOMEOWNER_UPLOAD_KINDS = ['policy_dec', 'carrier_estimate', 'denial_letter', 'correspondence'];

export const FIELD_DOC_KINDS = {
  contractor: ['eagleview', 'hover', 'roofr', 'measurement_report', 'storm_report', 'estimate', 'carrier_letter', 'other'],
  public_adjuster: ['xactimate_pdf', 'xactimate_esx', 'claim_doc', 'other'],
  appraiser: ['appraisal_report', 'appraisal_award', 'other'],
  attorney: ['legal_status', 'other'],
};

export const ROLE_DOC_KINDS = {
  contractor: [...FIELD_DOC_KINDS.contractor, ...INSURANCE_DOC_KINDS, 'correspondence', 'itel_report'],
  homeowner: [...HOMEOWNER_UPLOAD_KINDS],
  public_adjuster: [...FIELD_DOC_KINDS.public_adjuster, ...INSURANCE_DOC_KINDS, 'correspondence'],
  appraiser: FIELD_DOC_KINDS.appraiser,
  attorney: FIELD_DOC_KINDS.attorney,
};

export const CORRESPONDENCE_CHANNELS = [
  { id: 'email', label: 'Email' },
  { id: 'letter', label: 'Letter' },
  { id: 'portal', label: 'Portal' },
  { id: 'phone', label: 'Phone' },
];

export const CORRESPONDENCE_DIRECTIONS = [
  { id: 'from_carrier', label: 'From carrier' },
  { id: 'to_carrier', label: 'To carrier' },
  { id: 'from_homeowner', label: 'From homeowner' },
  { id: 'from_contractor', label: 'From contractor' },
  { id: 'from_adjuster', label: 'From adjuster' },
];

export const SCOPE_FLAGS = [
  { id: 'drip_edge', label: 'Drip edge' },
  { id: 'ice_water', label: 'Ice & water' },
  { id: 'starter', label: 'Starter' },
  { id: 'ridge_cap', label: 'Ridge cap' },
  { id: 'steep_high', label: 'Steep / high' },
  { id: 'overhead_profit', label: 'O&P' },
];

export const ITEL_AVAILABILITY = [
  { id: 'available', label: 'Available' },
  { id: 'discontinued', label: 'Discontinued' },
  { id: 'similar_match', label: 'Similar Match Only' },
  { id: 'pending', label: 'Pending' },
];

export const SHINGLE_EXPOSURES = ['5"', '5 5/8"', '5 7/8"', '6"'];
export const SHINGLE_LENGTHS = ['36"', '39 3/8"', '40"', '42"'];
export const SHINGLE_TYPES = [
  '3-Tab (English 36")',
  'Architectural / Laminate (Metric 39 3/8")',
  'Architectural / Laminate (Metric 40")',
  'Architectural / Laminate',
];

export const COMPARISON_DISCLAIMER =
  'Figures are extracted from uploaded files or entered by the user for factual comparison. Verify against original PDFs — not an insurance adjustment, coverage opinion, or legal advice.';

export const MATERIALS_NOTE =
  'Shingle size and the ITEL report are what the inspection recorded for this packet. ClaimPacket does not decide repair, replacement, or whether a product matches.';

export const HARD_RULE =
  'This page describes the kinds of professionals a homeowner may contact. It does not tell you which one to choose. ClaimPacket does not route a claim, does not rank listings, and does not give legal advice or an opinion about what a policy covers.';

export const ALABAMA_PA_NOTE =
  'Alabama does not license public adjusters. See Ala. Code § 34-3-6. Independent appraisers and property insurance attorneys are shown. The public adjuster option is not.';

export const LOUISIANA_PA_NOTE =
  'Louisiana prohibits public adjuster fees that are a percentage of the claim or a contingency. Public adjuster fees in Louisiana are limited to a flat fee or an hourly fee under La. R.S. 22:1703. This is a statutory note. ClaimPacket does not set fees and does not suggest whether to hire a public adjuster.';

export const FLORIDA_DISCLOSURE =
  'Florida directory notice (Rule 4-7.22, Rules Regulating The Florida Bar). These are flat sample listings. ClaimPacket does not endorse, rate, or recommend any lawyer or firm. The sample firms are unaffiliated with ClaimPacket and with each other. A listing is not a referral. At least four sample law firms are shown for Florida so the list is not a single-firm advertisement.';

export const ATTESTATION =
  'I am disinterested and impartial as to this property and the parties. I am not being paid to advocate for one side. This attestation is my own confirmation, not a statement by ClaimPacket.';

export const PROGRESS_PRIVACY =
  'Private legal and claim communications stay strictly between the homeowner and the professional they chose.';

export const PACKET_DISCLAIMER =
  'This packet collects inspection facts, file names, and homeowner authorizations. It is not an Xactimate estimate, not an EagleView or Hover measurement, not a coverage determination, and not legal advice. Measurements written here were transcribed from an imported report or typed by the user. ClaimPacket did not calculate them.';

export const PRODUCT_LINE =
  'Flat subscription software for a property packet and a homeowner-controlled handoff. No per-claim fee. No commission.';

export const DIRECTORY_SORT_NOTE =
  'Listed A to Z by firm name. This is not a ranking, a rating, or a referral.';

export const SAMPLE_LISTING = 'Sample listing. Not a real license. Not an endorsement.';

const OPTIONS = {
  public_adjuster: {
    role: 'public_adjuster',
    title: 'Public adjuster',
    summary:
      'A public adjuster is a person who, in states that license the work, may be hired by a policyholder to document a loss and present the claim to the insurance company. A public adjuster works for the policyholder, not for the insurer.',
    works_for: 'The policyholder, under a separate contract with that person.',
    focus: 'Documenting the loss and presenting the claim.',
    limit:
      'Does not decide whether a policy covers a loss, does not represent someone in court, and is not licensed in every state.',
  },
  appraiser: {
    role: 'appraiser',
    title: 'Independent appraiser',
    summary:
      'An independent appraiser is a disinterested person who may be named when an insurance policy’s appraisal clause is used to address the amount of a loss. Appraisal is not a lawsuit. ClaimPacket does not say whether any policy’s appraisal clause applies.',
    works_for: 'Neither side. The appraiser is there to be impartial.',
    focus: 'The amount of the loss, if an appraisal process is actually underway.',
    limit:
      'Does not decide coverage and does not represent either party. ClaimPacket does not say whether appraisal is available on a policy.',
  },
  attorney: {
    role: 'attorney',
    title: 'Property insurance attorney',
    summary:
      'A property insurance attorney is a lawyer a homeowner may hire to review a claim and, where the homeowner and the lawyer agree, to represent the homeowner in a dispute with an insurer.',
    works_for: 'The homeowner, as legal counsel, if the homeowner hires them.',
    focus: 'Legal rights, the policy, and representation if a dispute needs a lawyer.',
    limit:
      'Does not replace a field inspection. ClaimPacket does not tell a homeowner to hire a lawyer.',
  },
};

export function roleLabel(id) {
  return ROLES.find((r) => r.id === id)?.label || id;
}

export function roleShort(id) {
  return ROLES.find((r) => r.id === id)?.short || id;
}

export function milestoneLabel(id) {
  return MILESTONES.find((m) => m.id === id)?.label || id;
}

export function responseLabel(id) {
  return CARRIER_RESPONSES.find((r) => r.id === id)?.label || id;
}

export function stateName(id) {
  return STATES.find((s) => s.id === id)?.name || id;
}

export function normalizeResponse(value) {
  const raw = String(value || '').trim().toLowerCase().replace(/[_-]+/g, ' ');
  const map = {
    pending: 'pending',
    'partial payment': 'partial_payment',
    'partial': 'partial_payment',
    'full denial': 'full_denial',
    denial: 'full_denial',
    denied: 'full_denial',
  };
  return map[raw] || null;
}

export function guideFor(state) {
  const code = String(state || '').toUpperCase();
  if (!STATE_IDS.includes(code)) {
    return null;
  }
  const paHidden = code === 'AL';
  const options = [];
  if (!paHidden) {
    const pa = { ...OPTIONS.public_adjuster, statutory_note: code === 'LA' ? LOUISIANA_PA_NOTE : null };
    options.push(pa);
  }
  options.push({ ...OPTIONS.appraiser, statutory_note: null });
  options.push({ ...OPTIONS.attorney, statutory_note: null });
  return {
    state: code,
    state_name: stateName(code),
    hard_rule: HARD_RULE,
    pa_hidden: paHidden,
    alabama_note: paHidden ? ALABAMA_PA_NOTE : null,
    louisiana_note: code === 'LA' ? LOUISIANA_PA_NOTE : null,
    florida_disclosure: code === 'FL' ? FLORIDA_DISCLOSURE : null,
    options,
    sort_note: DIRECTORY_SORT_NOTE,
  };
}
