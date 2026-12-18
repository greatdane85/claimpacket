const baseInput = document.querySelector('#base');
const status = document.querySelector('#status');
const detected = document.querySelector('#detected');
const results = document.querySelector('#results');
const form = document.querySelector('#create');

const DEFAULT_BASE = 'http://127.0.0.1:8787';

function setStatus(text) {
  status.textContent = text || '';
}

async function loadBase() {
  const stored = await chrome.storage.local.get({ base: DEFAULT_BASE });
  baseInput.value = stored.base || DEFAULT_BASE;
}

function origin() {
  return baseInput.value.replace(/\/$/, '');
}

baseInput.addEventListener('change', () => {
  chrome.storage.local.set({ base: origin() });
});

async function headers() {
  return {
    'content-type': 'application/json',
    'x-claimpacket-role': 'contractor',
    'x-claimpacket-actor': 'CRM extension',
  };
}

function fillAddress(text) {
  form.elements.address.value = text;
}

async function lookup(address) {
  setStatus('Looking up that address…');
  results.innerHTML = '';
  const response = await fetch(`${origin()}/api/lookup?address=${encodeURIComponent(address)}`, { headers: await headers() });
  const data = await response.json();
  if (!response.ok) {
    setStatus(data.error || 'Lookup failed. Check the app URL.');
    return;
  }
  if (!data.packets?.length) {
    setStatus('No matching packet. You can create one below. This does not send the job to a public adjuster.');
    fillAddress(address);
    return;
  }
  setStatus(`${data.packets.length} matching packet${data.packets.length === 1 ? '' : 's'}.`);
  data.packets.forEach((packet) => {
    const card = document.createElement('article');
    const flag = packet.is_sample ? '<p class="sample">Sample</p>' : '';
    card.innerHTML = `${flag}<strong></strong><p></p><button type="button" class="ghost">Open packet</button>`;
    card.querySelector('strong').textContent = packet.address;
    card.querySelector('p').textContent = `${packet.city}, ${packet.state} · ${packet.milestone_label}`;
    card.querySelector('button').addEventListener('click', () => {
      chrome.tabs.create({ url: `${origin()}/packets/${packet.id}` });
    });
    results.appendChild(card);
  });
}

document.querySelector('#scan').addEventListener('click', async () => {
  setStatus('');
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) {
    setStatus('No active tab.');
    return;
  }
  let addresses = [];
  try {
    const reply = await chrome.tabs.sendMessage(tab.id, { type: 'claimpacket:scan' });
    addresses = reply?.addresses || [];
  } catch {
    setStatus('This tab did not share an address. Reload the CRM page, or type the street below.');
    return;
  }
  detected.innerHTML = '';
  if (!addresses.length) {
    setStatus('No street address found on this tab.');
    return;
  }
  addresses.forEach((address) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'ghost';
    button.textContent = address;
    button.addEventListener('click', () => lookup(address));
    detected.appendChild(button);
  });
  lookup(addresses[0]);
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const body = Object.fromEntries(new FormData(form).entries());
  setStatus('Creating packet…');
  const response = await fetch(`${origin()}/api/packets`, {
    method: 'POST',
    headers: await headers(),
    body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) {
    setStatus(data.error || 'Could not create the packet.');
    return;
  }
  chrome.tabs.create({ url: data.packet.workspace_url || `${origin()}/packets/${data.packet.id}` });
  setStatus(`Created ${data.packet.short_id}.`);
});

loadBase();
