export async function api(path, { method = 'GET', body, form, session } = {}) {
  const headers = {};
  if (session?.role) headers['X-ClaimPacket-Role'] = session.role;
  if (session?.actor) headers['X-ClaimPacket-Actor'] = session.actor;
  const opts = { method, headers };
  if (form) {
    opts.body = form;
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const response = await fetch(path, opts);
  const text = await response.text();
  let data = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text.slice(0, 180) };
    }
  }
  if (!response.ok) {
    const error = new Error(data.error || `Request failed (${response.status})`);
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
}
