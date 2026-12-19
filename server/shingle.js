const CALLOUT =
  'Dimensional mismatch — suggested repair shingle will not course or interlock cleanly with the existing roof.';

export function parseInches(value) {
  const text = String(value || '')
    .trim()
    .toLowerCase()
    .replace(/inches|inch|\bin\b/g, '')
    .replace(/["”]/g, '')
    .trim();
  if (!text) return null;
  const mixed = text.match(/^(\d+(?:\.\d+)?)\s*[-\s]\s*(\d+)\s*\/\s*(\d+)$/);
  if (mixed) {
    const denom = Number(mixed[3]);
    if (!denom) return null;
    return Number(mixed[1]) + Number(mixed[2]) / denom;
  }
  const frac = text.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (frac) {
    const denom = Number(frac[2]);
    if (!denom) return null;
    return Number(frac[1]) / denom;
  }
  const num = Number(text);
  return Number.isFinite(num) ? num : null;
}

function nearlyEqual(left, right) {
  return Math.abs(left - right) < 0.02;
}

function formatDelta(delta) {
  const sign = delta > 0 ? '+' : '−';
  const abs = Math.abs(delta);
  const eighths = Math.round(abs * 8);
  if (Math.abs(abs * 8 - eighths) < 0.02 && eighths > 0) {
    const whole = Math.floor(eighths / 8);
    let num = eighths % 8;
    let den = 8;
    while (num && num % 2 === 0 && den % 2 === 0) {
      num /= 2;
      den /= 2;
    }
    const frac = num ? `${num}/${den}` : '';
    const body = whole && frac ? `${whole} ${frac}` : frac || String(whole);
    return `${sign}${body} in`;
  }
  const rounded = Math.round(abs * 1000) / 1000;
  return `${sign}${rounded} in`;
}

function side(existing, suggested) {
  const existingIn = parseInches(existing);
  const suggestedIn = parseInches(suggested);
  if (existingIn == null || suggestedIn == null) {
    return {
      existing: existing || '',
      suggested: suggested || '',
      match: null,
      delta: null,
      delta_label: '',
    };
  }
  const delta = suggestedIn - existingIn;
  const match = nearlyEqual(existingIn, suggestedIn);
  return {
    existing: existing || '',
    suggested: suggested || '',
    match,
    delta,
    delta_label: match ? '' : formatDelta(delta),
  };
}

export function shingleComparison(materials = {}) {
  const exposure = side(materials.shingle_exposure, materials.suggested_exposure);
  const length = side(materials.shingle_length, materials.suggested_length);
  const compared = exposure.match != null || length.match != null;
  const mismatch = exposure.match === false || length.match === false;
  return {
    exposure,
    length,
    compared,
    mismatch,
    callout: mismatch ? CALLOUT : '',
  };
}

export function checklistReadiness(items = []) {
  const total = items.length;
  const done = items.filter((item) => item.status && item.status !== 'open').length;
  return {
    checklist_total: total,
    checklist_done: done,
    checklist_left: Math.max(0, total - done),
    checklist_complete: total > 0 && done === total,
  };
}
