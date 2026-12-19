import fs from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'claimpacket-'));
process.env.CLAIMPACKET_DB = path.join(tmp, 'test.sqlite');
process.env.CLAIMPACKET_UPLOADS = path.join(tmp, 'uploads');

const { openDb, buildTextPdf } = await import('../server/db.js');
const { createApp } = await import('../server/index.js');
const { parseMeasurementReport, parseContractorEstimate, parseCarrierEstimate, comparisonDeltas, extractPdfText } = await import('../server/extract.js');
const { parseInches, shingleComparison } = await import('../server/shingle.js');

const failures = [];
function check(condition, message) {
  if (!condition) failures.push(message);
}

const db = openDb();
const server = await new Promise((resolve) => {
  const handle = createApp(db).listen(0, '127.0.0.1', () => resolve(handle));
});
const base = `http://127.0.0.1:${server.address().port}`;

async function call(urlPath, { method = 'GET', role = 'contractor', actor = 'Verifier', body, form, headers = {} } = {}) {
  const opts = {
    method,
    headers: { 'x-claimpacket-role': role, 'x-claimpacket-actor': actor, ...headers },
  };
  if (form) opts.body = form;
  else if (body !== undefined) {
    opts.headers['content-type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const response = await fetch(base + urlPath, opts);
  const text = await response.text();
  let data = text;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text.slice(0, 180) };
  }
  return { status: response.status, data, contentType: response.headers.get('content-type') || '' };
}

function walk(dir, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === 'data' || entry.name === 'verify.mjs') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, acc);
    else if (/\.(js|jsx|mjs|md|css|html)$/.test(entry.name)) acc.push(full);
  }
  return acc;
}

const banned = [
  'we recommend',
  'you should hire',
  'you should choose',
  'best option',
  'preferred provider',
  'bidding board',
  'commission rate',
  'payout',
  'auto-route',
  'routes the claim',
];
for (const file of walk(root)) {
  const text = fs.readFileSync(file, 'utf8').toLowerCase();
  for (const phrase of banned) {
    if (text.includes(phrase)) failures.push(`${path.relative(root, file)} contains “${phrase}”`);
  }
}
const copy = fs.readFileSync(path.join(root, 'server/copy.js'), 'utf8');
for (const phrase of ['Ala. Code § 34-3-6', 'La. R.S. 22:1703', '4-7.22', 'disinterested and impartial']) {
  check(copy.includes(phrase), `copy.js missing ${phrase}`);
}
check(
  fs.readFileSync(path.join(root, 'client/src/pages/Packet.jsx'), 'utf8').includes('Grant Read-Only Packet Access'),
  'directory button label missing'
);
check(
  /plugins:\s*\[\s*react\(\)\s*\]/.test(fs.readFileSync(path.join(root, 'vite.config.js'), 'utf8')),
  'vite react plugin must run so the production build has React in scope'
);
check(copy.includes('Figures are extracted from uploaded files'), 'comparison disclaimer');
check(copy.includes('ITEL Report'), 'ITEL document kind');
check(copy.includes('5 5/8"'), 'shingle exposure presets');

const packetUi = fs.readFileSync(path.join(root, 'client/src/pages/Packet.jsx'), 'utf8');
check(packetUi.includes('+ Upload insurance doc'), 'homeowner upload stays behind a short button');
check(packetUi.includes('Your next step'), 'homeowner next heading');
check(packetUi.includes('Send Report to Adjuster') && packetUi.includes('Your Claim Report is Ready') && packetUi.includes('Mark as Sent to Adjuster'), 'homeowner send report action');
const homeownerViewFn = packetUi.slice(packetUi.indexOf('function HomeownerView'), packetUi.indexOf('function HomeownerNext'));
check(homeownerViewFn.includes('ho-hero') && !homeownerViewFn.includes('ComparisonEditor') && !homeownerViewFn.includes('Correct a figure'), 'homeowner view has no figure editor');
check(!packetUi.includes("['compare', 'Compare']") && !packetUi.includes("['insurance', 'Insurance']") && !packetUi.includes("['summary', 'Summary']"), 'contractor tab bar stays at four sections');
check(packetUi.includes("['overview', 'Overview']") && packetUi.includes("['checklist', 'Inspection']") && packetUi.includes("['files', 'Files']") && packetUi.includes("['letters', 'Letters']"), 'contractor tabs are overview, inspection, files, and letters');
const overviewFn = packetUi.slice(packetUi.indexOf('function ContractorOverview'), packetUi.indexOf('function ChecklistEditor'));
check(overviewFn.includes('Correct a figure') && overviewFn.includes('ComparisonEditor'), 'contractor edits figures on the overview tab');
check(overviewFn.includes('Share & CRM link') && overviewFn.includes('ProgressTimeline'), 'overview keeps progress and the share disclosure');
const inspectionFn = packetUi.slice(packetUi.indexOf('function ChecklistEditor'), packetUi.indexOf('function MeasurementNotes'));
const proFn = packetUi.slice(packetUi.indexOf('function ProInspection'), packetUi.indexOf('function AccessList'));
check(!overviewFn.includes('MaterialsCard') && !overviewFn.includes('Additional measurement notes'), 'overview does not repeat inspection details');
check(inspectionFn.includes('MaterialsCard') && packetUi.includes('function MeasurementNotes'), 'inspection keeps ITEL, shingle size, and measurement notes');
check(proFn.includes('MaterialsCard'), 'public adjuster and appraiser packet still shows shingle size');
check(packetUi.includes('+ Add photo') && packetUi.includes('+ Upload file'), 'upload forms stay collapsed behind add buttons');
check(packetUi.includes('Send your packet to your insurance company'), 'step 1 heading');
check(packetUi.includes('Mark as Sent to Adjuster'), 'mark sent button');
check(packetUi.includes('Still denied / unresolved — show my options'), 'step 2 reveal');
check(packetUi.includes('ProgressTimeline'), 'contractor timeline is on the packet');
check(fs.readFileSync(path.join(root, 'client/src/pages/Dashboard.jsx'), 'utf8').includes('ProgressTimeline'), 'contractor list shows progress');
const recordsUi = fs.readFileSync(path.join(root, 'client/src/pages/Records.jsx'), 'utf8');
const styles = fs.readFileSync(path.join(root, 'client/src/styles.css'), 'utf8');
check(recordsUi.includes('Photos ({photos.length})') && recordsUi.includes('photo-folder-box'), 'photo folder box');
check(recordsUi.includes('Roof size') && recordsUi.includes('Repair total') && recordsUi.includes('See full breakdown'), 'homeowner comparison summary rows');
check(recordsUi.includes('Auto-pulled from'), 'contractor comparison uses one source line');
check(fs.readFileSync(path.join(root, 'client/src/session.jsx'), 'utf8').includes('/report'), 'homeowner report route');
check(recordsUi.includes('<h2>Documents</h2>') && recordsUi.includes('Recent letters'), 'homeowner documents heading and recent letters stay');
check(
  recordsUi.includes('Insurance and carrier files') && recordsUi.includes('title="Reports"') && recordsUi.includes('doc-fold') && recordsUi.includes('{title} ({documents.length})'),
  'document categories collapse into counted disclosure rows'
);
check(styles.includes('.doc-fold') && styles.includes('.file-list.dense'), 'document rows use the dense folder styles');
check(packetUi.includes("grouped={role === 'contractor'}") && packetUi.includes('DocumentGroups'), 'contractor files tab uses the compact document groups');
check(packetUi.includes('title="Documents" documents={detail.documents} meta={meta} grouped'), 'homeowner files tab uses the same document folders');
check(recordsUi.includes('+ Log email or letter') && recordsUi.includes('+ Upload insurance doc'), 'letter and insurance forms stay collapsed');
check(packetUi.includes('PhotoFolder'), 'photo folder is on the packet views');
check(styles.includes('overflow-x: hidden') && styles.includes('min-width: 0') && styles.includes('text-overflow: ellipsis'), 'mobile containment rules');
check(styles.includes('.ho-bottom') && styles.includes('grid-template-columns: repeat(4'), 'packet tabs stay in a four-column bottom bar');
check(packetUi.includes('Your Report Is Being Prepared') && packetUi.includes('Unlocks automatically once your contractor finishes the packet'), 'homeowner send stays locked until the checklist is complete');
check(packetUi.includes('left before homeowner can send report') && packetUi.includes('Checklist complete — Send Report to Adjuster is unlocked for the homeowner'), 'contractor sees the homeowner send gate');
check(packetUi.includes('Packet Ready for Homeowner') && packetUi.includes('Claim Packet Ready for Review') && packetUi.includes('Appraisal Packet Ready') && packetUi.includes('Dispute Packet Ready'), 'each role has a hero action card');
check(recordsUi.includes('Suggested repair shingle') && recordsUi.includes('ITEL suggested repair'), 'shingle comparison labels are on the materials card');
check(fs.readFileSync(path.join(root, 'server/shingle.js'), 'utf8').includes('Dimensional mismatch'), 'shingle mismatch callout is defined');
const shareAt = packetUi.indexOf('Share & CRM link');
const overviewAt = packetUi.indexOf('function ContractorOverview');
check(shareAt > overviewAt && overviewAt > 0, 'homeowner link stays on the contractor overview');
const shell = fs.readFileSync(path.join(root, 'client/src/ui.jsx'), 'utf8');
check(
  shell.includes('homeownerScreen') && shell.includes("session.role === 'homeowner'") && shell.includes("path.startsWith('/h/')"),
  'CRM bridge tab is hidden for the homeowner role and for /h/ links'
);
check(shell.includes('homeownerScreen') && shell.indexOf('CRM bridge') > shell.indexOf('homeownerScreen'), 'CRM bridge is inside the homeowner-screen guard');
check(
  shell.includes("const privateHomeownerLink = path.startsWith('/h/')") && shell.includes("privateHomeownerLink ? 'app homeowner-app'"),
  'zero-chrome homeowner shell is only for /h/ share links'
);

const eagleText = `EagleView PremiumReport
Total Roof Area: 2,840 sq ft
Squares: 28.4
Predominant Pitch: 6/12
Ridge: 42 ft
Hip: 64 ft
Valley: 18 ft
Eave: 156 ft
Rake: 88 ft
Waste: 12%`;
const contractorText = `Contractor Estimate
Total RCV: $16,840.00
Roof Squares: 28.4
Waste: 15%
Drip Edge: Included
Ice & Water: Included
Starter: Included
Ridge Cap: Included
Steep/High: Included
O&P: Included`;
const carrierText = `Carrier Estimate / Scope
Carrier RCV: $11,250.00
Carrier ACV: $8,900.00
Deductible: $1,500.00
Recoverable Depreciation: $2,350.00
Non-Recoverable Depreciation: $0.00
Squares Allowed: 21.7
Drip Edge: Included
Ice & Water: Not included
Starter: Included
Ridge Cap: Included
Steep/High: Not included
O&P: Not included`;
const measured = parseMeasurementReport(eagleText);
const estimated = parseContractorEstimate(contractorText);
const carrier = parseCarrierEstimate(carrierText);
check(measured.squares === 28.4 && measured.pitch === '6/12' && measured.ridge_lf === 42 && measured.waste_pct === 12, 'EagleView text parser');
check(measured.report_label === 'EagleView', 'EagleView label');
check(estimated.rcv === 16840 && estimated.squares === 28.4 && estimated.flags.drip_edge === true && estimated.flags.overhead_profit === true, 'contractor estimate parser');
check(
  carrier.rcv === 11250 &&
    carrier.acv === 8900 &&
    carrier.deductible === 1500 &&
    carrier.recoverable_depreciation === 2350 &&
    carrier.non_recoverable_depreciation === 0 &&
    carrier.squares === 21.7 &&
    carrier.flags.ice_water === false &&
    carrier.flags.starter === true,
  'carrier estimate parser'
);
const deltas = comparisonDeltas({ measurement: measured, contractor: estimated, carrier });
check(deltas.squares_carrier_vs_measurement === -6.7, `square gap ${deltas.squares_carrier_vs_measurement}`);
check(deltas.rcv_carrier_vs_contractor === -5590, `rcv gap ${deltas.rcv_carrier_vs_contractor}`);
const areaOnly = parseMeasurementReport('Hover report\nTotal Roof Area: 4,260 sq ft\nRidge: 186 ft');
check(areaOnly.squares === 42.6 && areaOnly.ridge_lf === 186 && areaOnly.report_label === 'Hover', 'area-to-squares conversion');

const health = await call('/api/health');
check(health.status === 200 && health.data.ok, 'health');

const list = await call('/api/packets');
const states = new Set(list.data.packets.map((packet) => packet.state));
for (const state of ['TX', 'LA', 'FL', 'AL']) check(states.has(state), `seed missing ${state}`);
check(list.data.packets.every((packet) => packet.is_sample), 'seed packets should be marked sample');
check(list.data.packets.some((packet) => packet.short_id === 'tx1842'), 'tx packet');
check(list.data.packets.some((packet) => packet.milestone === 'packet_ready' && packet.state === 'LA'), 'LA ready');
check(list.data.packets.some((packet) => packet.state === 'FL' && packet.milestone === 'in_review'), 'FL in review');
const txSample = list.data.packets.find((packet) => packet.short_id === 'tx1842');
const laSample = list.data.packets.find((packet) => packet.short_id === 'la0906');
const flSample = list.data.packets.find((packet) => packet.short_id === 'fl4418');
const alSample = list.data.packets.find((packet) => packet.short_id === 'al0210');
check(txSample?.milestone === 'sent_to_insurer' && txSample.sent_to_insurer_at, 'TX sent to insurer');
check(txSample?.progress?.steps?.[0]?.label === 'Packet created' && txSample.progress.steps[0].done, 'step 1 created');
check(txSample?.progress?.steps?.[1]?.label === 'Sent to homeowner' && txSample.progress.steps[1].done, 'TX step 2');
check(
  txSample?.progress?.steps?.[2]?.label === 'Homeowner sent to insurer' && txSample.progress.steps[2].done && txSample.progress.steps[2].at,
  'TX step 3 timestamp'
);
check(txSample?.progress?.steps?.[3]?.label === 'Homeowner escalated to pro' && txSample.progress.steps[3].done === false, 'TX step 4 waiting');
check(laSample?.progress?.steps?.[1]?.done && laSample.progress.steps[2].done === false, 'LA is with the homeowner and not yet sent to the insurer');
check(
  flSample?.progress?.steps?.[3]?.done && /public adjuster/i.test(flSample.progress.steps[3].detail),
  'FL timeline shows the public adjuster'
);
check(String(flSample?.progress?.privacy_note || '').includes('between the homeowner'), 'progress privacy note');
check(alSample?.progress?.steps?.[3]?.done, 'AL escalated');
check(/appraiser/i.test(alSample?.progress?.steps?.[3]?.detail || '') && /attorney/i.test(alSample.progress.steps[3].detail), 'AL timeline names appraiser and attorney');
check(!/public adjuster/i.test(alSample?.progress?.steps?.[3]?.detail || ''), 'AL timeline has no public adjuster');
check(/appraiser/i.test(alSample?.progress?.steps?.[3]?.detail || ''), 'AL timeline names the appraiser');
const txMail = await call('/api/packets/pkt_tx_westheimer', { role: 'homeowner', actor: 'Elena Vasquez' });
check(txMail.status === 200 && txMail.data.carrier_email.body.includes('1842 Westheimer'), 'carrier email lists the address');
check(txMail.data.carrier_email.body.includes('2026-05-16'), 'carrier email lists the date of loss');
check(txMail.data.carrier_email.body.includes(txMail.data.packet.claim_number), 'carrier email lists the claim number');
check(/comparison/i.test(txMail.data.carrier_email.body), 'carrier email mentions the comparison');

const alGuide = await call('/api/guide?state=AL');
check(alGuide.data.pa_hidden === true, 'AL hides PA');
check(!alGuide.data.options.some((option) => option.role === 'public_adjuster'), 'AL options omit PA');
check(String(alGuide.data.alabama_note).includes('Ala. Code § 34-3-6'), 'AL statute');

const laGuide = await call('/api/guide?state=LA');
check(String(laGuide.data.louisiana_note).includes('La. R.S. 22:1703'), 'LA statute');
check(String(laGuide.data.louisiana_note).toLowerCase().includes('percentage'), 'LA percentage note');
check(laGuide.data.options.some((option) => option.role === 'public_adjuster'), 'LA still shows PA');

const flDir = await call('/api/directory?state=FL');
const flLawyers = flDir.data.groups.find((group) => group.role === 'attorney').people;
check(flLawyers.length >= 4, 'FL has at least four law firms');
check(flDir.data.florida_disclosure.includes('4-7.22'), 'FL disclosure');
check(flLawyers.every((person) => person.is_sample), 'FL firms marked sample');
const names = flLawyers.map((person) => person.firm);
check(names.join('|') === [...names].sort((a, b) => a.localeCompare(b)).join('|'), 'FL firms alphabetical');

const alDir = await call('/api/directory?state=AL');
check(!alDir.data.groups.some((group) => group.role === 'public_adjuster'), 'AL directory has no PA');
check(String(alDir.data.alabama_note).includes('34-3-6'), 'AL directory note');

const pas = await call('/api/packets', { role: 'public_adjuster', actor: 'Jordan Ellis (demo)' });
check(pas.data.packets.some((packet) => packet.short_id === 'fl4418'), 'PA sees granted FL packet');
check(!pas.data.packets.some((packet) => packet.short_id === 'tx1842'), 'PA does not see ungranted TX packet');
const appraisers = await call('/api/packets', { role: 'appraiser' });
check(appraisers.data.packets.some((packet) => packet.short_id === 'al0210'), 'appraiser sees AL grant');
check(!appraisers.data.packets.some((packet) => packet.short_id === 'tx1842'), 'appraiser does not see TX');
const attorneys = await call('/api/packets', { role: 'attorney' });
check(attorneys.data.packets.some((packet) => packet.short_id === 'al0210'), 'attorney sees AL grant');
check(!attorneys.data.packets.some((packet) => packet.short_id === 'fl4418'), 'attorney does not see FL PA-only packet');

const blocked = await call('/api/packets/pkt_tx_westheimer', { role: 'public_adjuster' });
check(blocked.status === 403, 'PA cannot open an ungranted packet');

const created = await call('/api/packets', {
  method: 'POST',
  body: {
    address: '18 Maple St',
    city: 'Biloxi',
    state: 'MS',
    postal: '39530',
    homeowner_name: 'Ruth Sample',
    homeowner_email: 'ruth.sample@example.com',
    date_of_loss: '2026-12-01',
    carrier_name: 'Sample Carrier',
    carrier_response: 'Pending',
  },
});
check(created.status === 201, `create packet ${created.status} ${JSON.stringify(created.data).slice(0, 180)}`);
const packetId = created.data?.packet?.id;

const checklist = await call(`/api/packets/${packetId}/checklist/soft_metals`, {
  method: 'PUT',
  body: { status: 'concern', notes: 'Pipe jack split on the north slope.' },
});
check(checklist.status === 200, 'checklist save');
check(checklist.data.checklist.find((item) => item.key === 'soft_metals').status === 'concern', 'checklist status stored');

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);
const photoForm = new FormData();
photoForm.append('tag', 'soft_metals');
photoForm.append('caption', 'North pipe jack');
photoForm.append('file', new Blob([png], { type: 'image/png' }), 'jack.png');
const photo = await call(`/api/packets/${packetId}/photos`, { method: 'POST', form: photoForm });
check(photo.status === 201, `photo upload ${photo.status}`);
const longName = 'dji_fly_20261217_112022_748_1797528216536_photo_optimized.jpeg';
const longForm = new FormData();
longForm.append('tag', 'overview');
longForm.append('caption', 'Drone overview');
longForm.append('file', new Blob([png], { type: 'image/jpeg' }), longName);
const longPhoto = await call(`/api/packets/${packetId}/photos`, { method: 'POST', form: longForm });
check(longPhoto.status === 201 && longPhoto.data.photos.some((item) => item.original_name === longName), 'long drone filename is stored');

const docForm = new FormData();
docForm.append('kind', 'eagleview');
docForm.append('file', new Blob(['%PDF-1.4 sample eagleview'], { type: 'application/pdf' }), 'eagleview.pdf');
const doc = await call(`/api/packets/${packetId}/documents`, { method: 'POST', form: docForm });
check(doc.status === 201, `document upload ${doc.status}`);

const manifest = await call(`/api/packets/${packetId}/manifest.json`);
check(manifest.data.format === 'claimpacket.manifest.v1', 'manifest format');
check(manifest.data.photos.length === 2 && manifest.data.documents.length === 1, 'manifest includes uploads');
check(String(manifest.data.disclaimer).includes('not legal advice'), 'manifest disclaimer');

const ready = await call(`/api/packets/${packetId}/milestone`, { method: 'POST', body: { milestone: 'packet_ready' } });
check(ready.status === 200 && ready.data.packet.milestone === 'packet_ready', 'contractor marks ready');
const tooFar = await call(`/api/packets/${packetId}/milestone`, { method: 'POST', body: { milestone: 'resolved' } });
check(tooFar.status === 403, 'contractor cannot resolve');
check(ready.data.progress.steps[1].done && ready.data.progress.steps[2].done === false, 'ready packet is sent to the homeowner');

const contractorSent = await call(`/api/packets/${packetId}/sent-to-insurer`, {
  method: 'POST',
  body: { claim_number: 'MS-100' },
});
check(contractorSent.status === 403, 'contractor cannot mark the packet sent to the insurer');

const lockedSend = await call(`/api/packets/${packetId}/sent-to-insurer`, {
  method: 'POST',
  role: 'homeowner',
  actor: 'Ruth Sample',
  body: { claim_number: 'MS-100' },
});
check(lockedSend.status === 409, `incomplete checklist blocks the homeowner send ${lockedSend.status}`);

for (const key of ['slopes', 'elevations', 'ridge_hip', 'flashing', 'interior', 'notes']) {
  const saved = await call(`/api/packets/${packetId}/checklist/${key}`, {
    method: 'PUT',
    body: { status: 'observed', notes: 'Reviewed for the send gate.' },
  });
  check(saved.status === 200, `checklist ${key} saved`);
}
const unlocked = await call(`/api/packets/${packetId}`);
check(unlocked.data.packet.checklist_complete === true, 'checklist unlocks after every item is reviewed');

const sent = await call(`/api/packets/${packetId}/sent-to-insurer`, {
  method: 'POST',
  role: 'homeowner',
  actor: 'Ruth Sample',
  body: { claim_number: 'MS-100' },
});
check(sent.status === 200 && sent.data.packet.milestone === 'sent_to_insurer', `homeowner marks sent ${sent.status} ${sent.data?.error || ''}`);
check(Boolean(sent.data.packet.sent_to_insurer_at), 'sent timestamp stored');
check(sent.data.progress.steps[2].done && sent.data.progress.steps[2].at === sent.data.packet.sent_to_insurer_at, 'timeline records the insurer send');
check(sent.data.progress.steps[3].done === false, 'timeline waits for a pro');
check(sent.data.carrier_email.body.includes('MS-100') && sent.data.carrier_email.body.includes('18 Maple St'), 'saved claim number is on the carrier email');
check(sent.data.activity.some((item) => item.summary.includes('sent to the insurance company')), 'send is on the activity log');

const sentAgain = await call(`/api/packets/${packetId}/sent-to-insurer`, {
  method: 'POST',
  role: 'homeowner',
  actor: 'Ruth Sample',
  body: { claim_number: 'MS-100' },
});
check(
  sentAgain.status === 200 && sentAgain.data.already_sent === true && sentAgain.data.packet.sent_to_insurer_at === sent.data.packet.sent_to_insurer_at,
  'second send keeps the first timestamp'
);

const listed = await call('/api/packets');
const listedNew = listed.data.packets.find((packet) => packet.id === packetId);
check(listedNew?.progress?.steps?.[2]?.done === true, 'contractor list includes the insurer step');

const contractorGrant = await call(`/api/packets/${packetId}/access`, {
  method: 'POST',
  body: { professional_id: 'pro_ap_magnolia' },
});
check(contractorGrant.status === 403, 'contractor cannot grant access');

const homeownerGrant = await call(`/api/packets/${packetId}/access`, {
  method: 'POST',
  role: 'homeowner',
  actor: 'Ruth Sample',
  body: { professional_id: 'pro_ap_magnolia' },
});
check(homeownerGrant.status === 201, `homeowner grant ${homeownerGrant.status} ${homeownerGrant.data?.error || ''}`);
check(homeownerGrant.data.packet.milestone === 'pro_authorized', 'grant moves milestone');
check(
  homeownerGrant.data.progress.steps[3].done && /appraiser/i.test(homeownerGrant.data.progress.steps[3].detail),
  'escalation timeline names the appraiser'
);
check(String(homeownerGrant.data.progress.privacy_note).includes('between the homeowner'), 'escalation keeps the privacy note');
check(
  homeownerGrant.data.activity.some((item) => item.summary.includes('granted read-only packet access')),
  'grant is on the activity log'
);

const again = await call(`/api/packets/${packetId}/access`, {
  method: 'POST',
  role: 'homeowner',
  actor: 'Ruth Sample',
  body: { professional_id: 'pro_ap_magnolia' },
});
check(again.status === 200 && again.data.already_granted === true, 'duplicate grant is idempotent');

const alEmail = await call('/api/packets/pkt_al_dauphin/access', {
  method: 'POST',
  role: 'homeowner',
  actor: 'James Whitaker',
  body: { role: 'public_adjuster', email: 'pa.sample@example.com', name: 'Pat Example' },
});
check(alEmail.status === 400 && String(alEmail.data.error).includes('34-3-6'), 'AL email invite cannot create a PA grant');

const beforeAttest = new FormData();
beforeAttest.append('kind', 'appraisal_report');
beforeAttest.append('file', new Blob(['award'], { type: 'application/pdf' }), 'award.pdf');
const deniedUpload = await call(`/api/packets/${packetId}/documents`, {
  method: 'POST',
  role: 'appraiser',
  form: beforeAttest,
});
check(deniedUpload.status === 403, 'appraiser upload blocked before attestation');

const authId = homeownerGrant.data.authorizations.find((item) => item.professional_id === 'pro_ap_magnolia').id;
const attest = await call(`/api/packets/${packetId}/attest`, {
  method: 'POST',
  role: 'appraiser',
  actor: 'Sam Okonkwo (demo)',
  body: { authorization_id: authId, accepted: true },
});
check(attest.status === 200 && attest.data.authorizations.find((item) => item.id === authId).attested_at, 'attestation stored');

const afterForm = new FormData();
afterForm.append('kind', 'appraisal_award');
afterForm.append('file', new Blob(['%PDF-1.4 award'], { type: 'application/pdf' }), 'award.pdf');
const award = await call(`/api/packets/${packetId}/documents`, { method: 'POST', role: 'appraiser', form: afterForm });
check(award.status === 201, `award upload ${award.status}`);
const reviewed = await call(`/api/packets/${packetId}/milestone`, {
  method: 'POST',
  role: 'appraiser',
  body: { milestone: 'in_review', note: 'Amount of loss file uploaded.' },
});
check(reviewed.status === 200 && reviewed.data.packet.milestone === 'in_review', 'appraiser sets in review');

const paAfter = await call('/api/packets', { role: 'public_adjuster' });
check(!paAfter.data.packets.some((packet) => packet.id === packetId), 'PA still cannot see an appraiser-only packet');

const lookup = await call('/api/lookup?address=1842%20Westheimer%20Rd%20Houston%20TX');
check(lookup.data.packets.some((packet) => packet.short_id === 'tx1842'), 'address lookup finds Houston sample');

const hook = await call('/api/webhooks/crm/packet', {
  method: 'POST',
  body: {
    address: '500 Royal St',
    city: 'New Orleans',
    state: 'Louisiana',
    zip: '70130',
    homeowner: 'Webhook Homeowner',
    email: 'webhook.sample@example.com',
    loss_date: '2026-08-01',
    carrier_response: 'Full Denial',
    crm_source: 'AccuLynx',
    crm_job_id: 'JOB-55',
  },
});
check(hook.status === 201 && hook.data.created === true && hook.data.drop_address.includes('@docs.claimpacket.com'), 'inbound webhook creates');
const hookAgain = await call('/api/webhooks/crm/packet', {
  method: 'POST',
  body: {
    address: '500 Royal St',
    city: 'New Orleans',
    state: 'LA',
    homeowner_name: 'Webhook Homeowner',
    date_of_loss: '2026-08-01',
    carrier_response: 'Full Denial',
    crm_source: 'AccuLynx',
    crm_job_id: 'JOB-55',
  },
});
check(hookAgain.status === 200 && hookAgain.data.created === false && hookAgain.data.packet_id === hook.data.packet_id, 'webhook idempotent');

const badHook = await call('/api/webhooks/crm/packet', {
  method: 'POST',
  body: { address: '1 Main', city: 'Denver', state: 'CO', homeowner_name: 'No', date_of_loss: '2026-01-01', carrier_response: 'Pending' },
});
check(badHook.status === 400, 'webhook rejects a state outside the five');

const saved = await call('/api/bridge', {
  method: 'PUT',
  body: { outbound_url: '', outbound_enabled: false, inbound_secret: 'demo-secret' },
});
check(saved.status === 200, 'bridge save');
const secretDenied = await call('/api/webhooks/crm/packet', {
  method: 'POST',
  body: {
    address: '9 Oak St',
    city: 'Mobile',
    state: 'AL',
    homeowner_name: 'Secret Test',
    date_of_loss: '2026-02-02',
    carrier_response: 'Pending',
    crm_source: 'Leap',
    crm_job_id: 'SEC-1',
  },
});
check(secretDenied.status === 401, 'inbound secret enforced');

let received = null;
const sink = await new Promise((resolve) => {
  const handle = createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      received = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      res.writeHead(204);
      res.end();
    });
  });
  handle.listen(0, '127.0.0.1', () => resolve(handle));
});
const sinkUrl = `http://127.0.0.1:${sink.address().port}/hook`;
const configured = await call('/api/bridge', {
  method: 'PUT',
  body: { outbound_url: sinkUrl, outbound_enabled: true, inbound_secret: '' },
});
check(configured.status === 200 && configured.data.outbound_enabled === true, 'outbound enabled');
const testSend = await call('/api/bridge/test', { method: 'POST', body: {} });
check(testSend.data.outbound?.ok === true, `outbound test ${JSON.stringify(testSend.data.outbound)}`);
check(received?.event === 'webhook.test', 'sink received the test');

const photoFile = photo.data.photos[0];
const fileRes = await fetch(base + photoFile.url);
check(fileRes.status === 200 && (fileRes.headers.get('content-type') || '').includes('image/png'), 'photo file served');

const tx = await call('/api/packets/pkt_tx_westheimer');
check(tx.status === 200, 'tx packet opens');
check(tx.data.comparison.measurement.squares === 28.4, 'tx measurement squares');
check(tx.data.deltas.squares_carrier_vs_measurement === -6.7, `tx square gap ${tx.data.deltas?.squares_carrier_vs_measurement}`);
check(tx.data.deltas.rcv_carrier_vs_contractor === -5590, 'tx rcv gap');
check(String(tx.data.comparison_disclaimer).includes('not an insurance adjustment'), 'packet disclaimer');
check(tx.data.documents.some((doc) => doc.kind === 'policy_dec'), 'tx policy declarations');
check(tx.data.documents.some((doc) => doc.kind === 'carrier_estimate'), 'tx carrier estimate file');
check(tx.data.documents.some((doc) => doc.kind === 'denial_letter'), 'tx partial letter');
check(tx.data.documents.some((doc) => doc.kind === 'payment_summary'), 'tx payment summary');
check(tx.data.documents.some((doc) => doc.kind === 'itel_report'), 'tx ITEL file');
check(tx.data.correspondence.length >= 2, 'tx correspondence');
check(tx.data.materials.itel_availability === 'discontinued', 'tx discontinued shingle');
check(tx.data.materials.shingle_exposure === '5"' && tx.data.materials.shingle_length === '36"', 'tx 5 inch by 36 inch');
check(tx.data.packet.checklist_complete === true, 'tx checklist is complete so the homeowner can send');
check(tx.data.materials.suggested_exposure === '5-5/8"' && tx.data.materials.suggested_length === '39-3/8"', 'tx suggested repair shingle size');
check(tx.data.materials.shingle_comparison.mismatch === true, 'tx existing shingle does not match the ITEL suggestion');
check(parseInches('5"') === 5 && parseInches('5 5/8"') === 5.625 && parseInches('5-5/8"') === 5.625 && parseInches('39.375"') === 39.375 && parseInches('39 3/8"') === 39.375, 'inch parser reads common shingle sizes');
check(shingleComparison({ shingle_exposure: '5"', suggested_exposure: '5-5/8"', shingle_length: '36"', suggested_length: '39-3/8"' }).callout.includes('Dimensional mismatch'), 'mismatch callout names the course problem');
check(tx.data.materials.shingle_type.includes('3-Tab'), 'tx 3-tab type');
check(tx.data.comparison.measurement.auto === true && tx.data.comparison.measurement.source.includes('EagleView'), 'tx auto badge source');

const la = await call('/api/packets/pkt_la_bordeaux');
check(la.data.comparison.measurement.squares === 42.6 && la.data.comparison.measurement.ridge_lf === 186, 'la hover figures');
check(la.data.materials.shingle_exposure === '5 5/8"' && la.data.materials.shingle_length === '39 3/8"', 'la metric shingle');
check(la.data.materials.shingle_comparison.mismatch === false && la.data.materials.shingle_comparison.exposure.match === true, 'la suggested shingle matches the existing size');
check(la.data.materials.shingle_type.includes('Metric 39 3/8'), 'la architectural type');
check(la.data.documents.some((doc) => doc.kind === 'denial_letter'), 'la denial letter');
check(la.data.correspondence.some((entry) => entry.channel === 'letter'), 'la letter log');

const fl = await call('/api/packets/pkt_fl_baycourt');
check(fl.data.comparison.measurement.squares === 31.2, 'fl eagleview squares');
check(fl.data.materials.itel_report_number === 'ITEL-51004', 'fl ITEL number');
check(fl.data.correspondence.length >= 2, 'fl correspondence');

const al = await call('/api/packets/pkt_al_dauphin');
check(al.data.documents.some((doc) => doc.kind === 'payment_summary'), 'al payment summary');
check(al.data.materials.itel_availability === 'similar_match', 'al similar match');
check(al.data.packet.checklist_complete === false && al.data.packet.checklist_left === 2, 'al checklist stays incomplete');
check(al.data.comparison.carrier.squares === 18.5, 'al carrier squares');

const policyForm = new FormData();
policyForm.append('kind', 'policy_dec');
policyForm.append('file', new Blob(['%PDF-1.4 policy declarations'], { type: 'application/pdf' }), 'dec-page.pdf');
const policy = await call(`/api/packets/${packetId}/documents`, { method: 'POST', role: 'homeowner', actor: 'Ruth Sample', form: policyForm });
check(policy.status === 201 && policy.data.documents.some((doc) => doc.kind === 'policy_dec'), `homeowner insurance upload ${policy.status} ${policy.data?.error || ''}`);

const letter = await call(`/api/packets/${packetId}/correspondence`, {
  method: 'POST',
  role: 'homeowner',
  actor: 'Ruth Sample',
  body: {
    occurred_on: '2026-12-02',
    channel: 'email',
    direction: 'from_carrier',
    sender: 'Claims desk',
    subject: 'File received',
    body: 'The carrier wrote that the file was received.',
  },
});
check(letter.status === 201 && letter.data.correspondence.some((entry) => entry.subject === 'File received'), `correspondence create ${letter.status} ${letter.data?.error || ''}`);

const materialsSaved = await call(`/api/packets/${packetId}/materials`, {
  method: 'PUT',
  body: {
    itel_report_number: 'ITEL-100',
    itel_product: 'Sample laminate',
    itel_availability: 'available',
    shingle_exposure: '5 5/8"',
    shingle_length: '39 3/8"',
    shingle_type: 'Architectural / Laminate (Metric 39 3/8")',
    suggested_product: 'GAF Timberline HDZ',
    suggested_exposure: '5-5/8"',
    suggested_length: '39-3/8"',
  },
});
check(materialsSaved.status === 200 && materialsSaved.data.materials.shingle_exposure === '5 5/8"', `materials save ${materialsSaved.status}`);
check(materialsSaved.data.materials.suggested_product === 'GAF Timberline HDZ' && materialsSaved.data.materials.shingle_comparison.exposure.match === true, 'suggested shingle fields save and compare');
const materialsBlocked = await call(`/api/packets/${packetId}/materials`, {
  method: 'PUT',
  role: 'homeowner',
  actor: 'Ruth Sample',
  body: { shingle_exposure: '6"' },
});
check(materialsBlocked.status === 403, 'homeowner cannot edit inspection materials');

const eaglePdf = buildTextPdf(eagleText.split('\n'));
const pulledText = await extractPdfText(eaglePdf);
check(parseMeasurementReport(pulledText).squares === 28.4, `pdf text round trip ${pulledText.slice(0, 80)}`);
const eagleForm = new FormData();
eagleForm.append('kind', 'eagleview');
eagleForm.append('file', new Blob([eaglePdf], { type: 'application/pdf' }), 'roof-eagleview.pdf');
const pulled = await call(`/api/packets/${packetId}/documents`, { method: 'POST', form: eagleForm });
check(pulled.status === 201, `eagleview pdf upload ${pulled.status}`);
check(pulled.data.comparison.measurement.squares === 28.4 && pulled.data.comparison.measurement.auto === true, 'auto-pulled squares');
check(pulled.data.comparison.measurement.source === 'roof-eagleview.pdf', 'auto-pulled filename');

const carrierPdf = buildTextPdf(carrierText.split('\n'));
const carrierForm = new FormData();
carrierForm.append('kind', 'carrier_estimate');
carrierForm.append('file', new Blob([carrierPdf], { type: 'application/pdf' }), 'carrier-scope.pdf');
const carrierUpload = await call(`/api/packets/${packetId}/documents`, { method: 'POST', form: carrierForm });
check(carrierUpload.data.deltas.squares_carrier_vs_measurement === -6.7, `uploaded carrier gap ${carrierUpload.data.deltas?.squares_carrier_vs_measurement}`);
check(carrierUpload.data.comparison.carrier.auto === true, 'carrier auto badge');

const edited = await call(`/api/packets/${packetId}/comparison`, {
  method: 'PUT',
  body: {
    ...pulled.data.comparison,
    measurement: { ...carrierUpload.data.comparison.measurement, squares: 30, auto: false },
    carrier: carrierUpload.data.comparison.carrier,
  },
});
check(edited.status === 200 && edited.data.comparison.measurement.squares === 30, 'manual comparison edit');
check(edited.data.comparison.measurement.auto === false, 'manual edit clears the auto flag');
check(edited.data.deltas.squares_carrier_vs_measurement === -8.3, `edited gap ${edited.data.deltas?.squares_carrier_vs_measurement}`);
const homeownerEdit = await call(`/api/packets/${packetId}/comparison`, {
  method: 'PUT',
  role: 'homeowner',
  actor: 'Ruth Sample',
  body: {
    ...edited.data.comparison,
    measurement: { ...edited.data.comparison.measurement, squares: 12 },
  },
});
check(homeownerEdit.status === 403, 'homeowner cannot edit comparison figures');
const stillEdited = await call(`/api/packets/${packetId}`);
check(stillEdited.data.comparison.measurement.squares === 30, 'homeowner edit leaves contractor figures in place');

const notes = await call(`/api/packets/${packetId}`, {
  method: 'PATCH',
  body: { measurement_notes: 'Transcribed 28.4 squares from the imported report.' },
});
check(notes.status === 200 && notes.data.packet.measurement_notes.includes('28.4'), 'measurement notes still save');

const paRead = await call('/api/packets/pkt_fl_baycourt', { role: 'public_adjuster', actor: 'Andrea Palm (sample)' });
check(paRead.status === 200 && paRead.data.materials.shingle_length === '40"', 'public adjuster can read shingle length');
const appraiserRead = await call('/api/packets/pkt_al_dauphin', { role: 'appraiser', actor: 'Dana Holt (sample)' });
check(appraiserRead.status === 200 && appraiserRead.data.materials.shingle_exposure === '5"', 'appraiser can read shingle exposure');

await new Promise((resolve) => server.close(resolve));
await new Promise((resolve) => sink.close(resolve));

if (failures.length) {
  console.error(failures.map((item) => `- ${item}`).join('\n'));
  process.exit(1);
}
console.log('ClaimPacket verification passed.');
