import fs from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'claimpacket-'));
process.env.CLAIMPACKET_DB = path.join(tmp, 'test.sqlite');
process.env.CLAIMPACKET_UPLOADS = path.join(tmp, 'uploads');

const { openDb } = await import('../server/db.js');
const { createApp } = await import('../server/index.js');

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

const health = await call('/api/health');
check(health.status === 200 && health.data.ok, 'health');

const list = await call('/api/packets');
const states = new Set(list.data.packets.map((packet) => packet.state));
for (const state of ['TX', 'LA', 'FL', 'AL']) check(states.has(state), `seed missing ${state}`);
check(list.data.packets.every((packet) => packet.is_sample), 'seed packets should be marked sample');
check(list.data.packets.some((packet) => packet.short_id === 'tx1842'), 'tx packet');
check(list.data.packets.some((packet) => packet.milestone === 'packet_ready' && packet.state === 'LA'), 'LA ready');
check(list.data.packets.some((packet) => packet.state === 'FL' && packet.milestone === 'in_review'), 'FL in review');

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

const docForm = new FormData();
docForm.append('kind', 'eagleview');
docForm.append('file', new Blob(['%PDF-1.4 sample eagleview'], { type: 'application/pdf' }), 'eagleview.pdf');
const doc = await call(`/api/packets/${packetId}/documents`, { method: 'POST', form: docForm });
check(doc.status === 201, `document upload ${doc.status}`);

const manifest = await call(`/api/packets/${packetId}/manifest.json`);
check(manifest.data.format === 'claimpacket.manifest.v1', 'manifest format');
check(manifest.data.photos.length === 1 && manifest.data.documents.length === 1, 'manifest includes uploads');
check(String(manifest.data.disclaimer).includes('not legal advice'), 'manifest disclaimer');

const ready = await call(`/api/packets/${packetId}/milestone`, { method: 'POST', body: { milestone: 'packet_ready' } });
check(ready.status === 200 && ready.data.packet.milestone === 'packet_ready', 'contractor marks ready');
const tooFar = await call(`/api/packets/${packetId}/milestone`, { method: 'POST', body: { milestone: 'resolved' } });
check(tooFar.status === 403, 'contractor cannot resolve');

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

await new Promise((resolve) => server.close(resolve));
await new Promise((resolve) => sink.close(resolve));

if (failures.length) {
  console.error(failures.map((item) => `- ${item}`).join('\n'));
  process.exit(1);
}
console.log('ClaimPacket verification passed.');
