import { SCOPE_FLAGS } from './copy.js';

const FLAG_IDS = SCOPE_FLAGS.map((flag) => flag.id);

const MEASUREMENT_KINDS = new Set(['eagleview', 'hover', 'roofr', 'measurement_report']);

function blankFlags() {
  return {
    drip_edge: null,
    ice_water: null,
    starter: null,
    ridge_cap: null,
    steep_high: null,
    overhead_profit: null,
  };
}

export function emptyComparison() {
  return {
    measurement: {
      source: '',
      auto: false,
      report_label: '',
      squares: null,
      pitch: '',
      ridge_lf: null,
      hip_lf: null,
      valley_lf: null,
      eave_lf: null,
      rake_lf: null,
      waste_pct: null,
    },
    contractor: {
      source: '',
      auto: false,
      rcv: null,
      squares: null,
      waste_pct: null,
      flags: blankFlags(),
    },
    carrier: {
      source: '',
      auto: false,
      rcv: null,
      acv: null,
      deductible: null,
      recoverable_depreciation: null,
      non_recoverable_depreciation: null,
      squares: null,
      flags: blankFlags(),
    },
  };
}

export function parseNumber(raw) {
  if (raw == null || raw === '') return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  const cleaned = String(raw).replace(/[$,\s]/g, '');
  if (!cleaned) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

function round1(value) {
  return Math.round(value * 10) / 10;
}

function clip(value, max) {
  return String(value ?? '').replace(/\u0000/g, '').trim().slice(0, max);
}

function inRange(value, max) {
  const number = parseNumber(value);
  if (number == null || number < 0 || number > max) return null;
  return number;
}

function flagValue(value) {
  if (value === true || value === false) return value;
  const text = String(value ?? '').trim().toLowerCase();
  if (['true', 'yes', 'listed', 'included'].includes(text)) return true;
  if (['false', 'no', 'not_listed', 'missing'].includes(text)) return false;
  return null;
}

const RELINE_LABELS = [
  'Non-Recoverable Depreciation',
  'Recoverable Depreciation',
  'Predominant Pitch',
  'Total Roof Area',
  'Squares Allowed',
  'Roof Squares',
  'Total Squares',
  'Carrier RCV',
  'Carrier ACV',
  'Contractor RCV',
  'Estimate Total',
  'Total RCV',
  'Net ACV',
  'Overhead and Profit',
  'Overhead & Profit',
  'Ice & Water',
  'Ice and Water',
  'Drip Edge',
  'Ridge Cap',
  'Steep/High',
  'Steep / High',
  'Steep and High',
  'Deductible',
  'Squares',
  'Pitch',
  'Ridge',
  'Valley',
  'Eave',
  'Rake',
  'Waste',
  'Starter',
  'Hip',
  'O&P',
  'O & P',
];

export function reline(text) {
  let out = String(text || '').replace(/\r/g, '');
  for (const label of RELINE_LABELS) {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`[^\\S\\n]+(?=${escaped}\\b)`, 'gi'), '\n');
  }
  return out;
}

function linesOf(text) {
  return reline(text).split(/\n/);
}

function firstMatch(text, regex) {
  const match = String(text || '').match(regex);
  return match ? match[1] : null;
}

function polarity(line) {
  const lower = line.toLowerCase();
  if (/\b(not included|not allowed|not listed|missing|omitted|excluded|absent)\b|\bno\b/.test(lower)) return false;
  if (/\b(included|present|allowed|listed|yes|priced)\b|\bin scope\b/.test(lower)) return true;
  if (/\$\s*\d/.test(line) || /\b\d+(?:\.\d+)?\s*(?:lf|sq|ea)\b/i.test(line)) return true;
  return null;
}

export function parseScopeFlags(text) {
  const patterns = [
    ['drip_edge', /drip\s*edge/i],
    ['ice_water', /ice\s*(?:&|and)\s*water/i],
    ['starter', /\bstarter(?:\s+(?:strip|course|shingles?))?\b/i],
    ['ridge_cap', /ridge\s*cap/i],
    ['steep_high', /steep\s*(?:\/|&|and)\s*high|high\s*(?:\/|&|and)\s*steep|steep\s+charge/i],
    ['overhead_profit', /overhead\s*(?:and|&)\s*profit|\bo\s*&\s*p\b|\bo&p\b/i],
  ];
  const flags = {};
  for (const line of linesOf(text)) {
    for (const [key, pattern] of patterns) {
      if (!pattern.test(line)) continue;
      const value = polarity(line);
      if (value !== null) flags[key] = value;
    }
  }
  return flags;
}

function squaresFromLines(text, { allowedOnly = false } = {}) {
  for (const line of linesOf(text)) {
    const allowed = /squares?\s+allowed/i.test(line);
    if (allowedOnly !== allowed) continue;
    const labeled = line.match(/(?:roof\s+)?squares?(?:\s+allowed)?\s*[:=]\s*([\d,]+(?:\.\d+)?)/i);
    if (labeled) return parseNumber(labeled[1]);
    const trailing = line.match(/([\d,]+(?:\.\d+)?)\s+squares?\b/i);
    if (trailing) return parseNumber(trailing[1]);
  }
  return null;
}

function lengthFromLines(text, label) {
  const pattern = new RegExp(`^\\s*${label}(?:\\s+length)?\\s*[:=]?\\s*([\\d,]+(?:\\.\\d+)?)\\s*(?:lf|ft\\.?|feet|')?`, 'i');
  for (const line of linesOf(text)) {
    const match = line.match(pattern);
    if (match) return parseNumber(match[1]);
  }
  return null;
}

function wasteFromLines(text) {
  for (const line of linesOf(text)) {
    const match = line.match(/waste(?:\s*(?:factor|percentage|%))?\s*[:=]?\s*([\d,]+(?:\.\d+)?)\s*%?/i);
    if (match) return parseNumber(match[1]);
  }
  return null;
}

function pitchFromLines(text) {
  for (const line of linesOf(text)) {
    const match = line.match(/(?:predominant\s+)?pitch\s*[:=]?\s*(\d{1,2})\s*\/\s*(\d{1,2})/i);
    if (match) return `${Number(match[1])}/${Number(match[2])}`;
  }
  return null;
}

export function reportLabelFor(kind, text = '') {
  const hay = `${kind || ''}\n${text || ''}`;
  if (/eagleview/i.test(hay)) return 'EagleView';
  if (/hover/i.test(hay)) return 'Hover';
  if (/roofr/i.test(hay)) return 'Roofr';
  return 'Measurement';
}

export function parseMeasurementReport(text) {
  const explicit = squaresFromLines(text, { allowedOnly: false });
  let squares = explicit;
  if (squares == null) {
    const area = firstMatch(text, /total\s+roof\s+area\s*[:=]?\s*([\d,]+(?:\.\d+)?)\s*(?:sq\.?\s*ft|square\s*feet|sf)\b/i);
    const sqft = parseNumber(area);
    if (sqft != null) squares = round1(sqft / 100);
  }
  return {
    squares,
    pitch: pitchFromLines(text),
    ridge_lf: lengthFromLines(text, 'ridge(?!\\s*cap)'),
    hip_lf: lengthFromLines(text, 'hip'),
    valley_lf: lengthFromLines(text, 'valley'),
    eave_lf: lengthFromLines(text, 'eave'),
    rake_lf: lengthFromLines(text, 'rake'),
    waste_pct: wasteFromLines(text),
    report_label: reportLabelFor('', text),
  };
}

function moneyFromLines(text, pattern, { skipCarrier = false } = {}) {
  const regex = new RegExp(pattern, 'i');
  for (const line of linesOf(text)) {
    if (skipCarrier && /carrier/i.test(line)) continue;
    const match = line.match(regex);
    if (match) return parseNumber(match[1]);
  }
  return null;
}

export function parseContractorEstimate(text) {
  return {
    rcv: moneyFromLines(text, '(?:total\\s+rcv|contractor\\s+rcv|estimate\\s+total)\\s*[:=]?\\s*\\$?\\s*([\\d,]+(?:\\.\\d+)?)', { skipCarrier: true }),
    squares: squaresFromLines(text),
    waste_pct: wasteFromLines(text),
    flags: parseScopeFlags(text),
  };
}

export function parseCarrierEstimate(text) {
  const acv =
    moneyFromLines(text, 'carrier\\s+acv\\s*[:=]?\\s*\\$?\\s*([\\d,]+(?:\\.\\d+)?)') ??
    moneyFromLines(text, 'net\\s+acv\\s*[:=]?\\s*\\$?\\s*([\\d,]+(?:\\.\\d+)?)') ??
    moneyFromLines(text, '\\bacv\\s*[:=]?\\s*\\$?\\s*([\\d,]+(?:\\.\\d+)?)');
  return {
    rcv: moneyFromLines(text, 'carrier\\s+rcv\\s*[:=]?\\s*\\$?\\s*([\\d,]+(?:\\.\\d+)?)') ??
      moneyFromLines(text, '(?:^|\\s)rcv\\s*[:=]?\\s*\\$?\\s*([\\d,]+(?:\\.\\d+)?)'),
    acv,
    deductible: moneyFromLines(text, 'deductible\\s*[:=]?\\s*\\$?\\s*([\\d,]+(?:\\.\\d+)?)'),
    recoverable_depreciation: moneyFromLines(text, '(?<!non[-\\s])recoverable\\s+depreciation\\s*[:=]?\\s*\\$?\\s*([\\d,]+(?:\\.\\d+)?)'),
    non_recoverable_depreciation: moneyFromLines(text, 'non[-\\s]?recoverable\\s+depreciation\\s*[:=]?\\s*\\$?\\s*([\\d,]+(?:\\.\\d+)?)'),
    squares: squaresFromLines(text, { allowedOnly: true }) ?? squaresFromLines(text),
    flags: parseScopeFlags(text),
  };
}

export function parseByKind(kind, text) {
  if (MEASUREMENT_KINDS.has(kind)) {
    const parsed = parseMeasurementReport(text);
    parsed.report_label = reportLabelFor(kind, text);
    return parsed;
  }
  if (kind === 'estimate') return parseContractorEstimate(text);
  if (kind === 'carrier_estimate') return parseCarrierEstimate(text);
  return null;
}

export function comparisonDeltas(data) {
  const measurement = parseNumber(data?.measurement?.squares);
  const contractorSquares = parseNumber(data?.contractor?.squares);
  const carrierSquares = parseNumber(data?.carrier?.squares);
  const contractorRcv = parseNumber(data?.contractor?.rcv);
  const carrierRcv = parseNumber(data?.carrier?.rcv);
  return {
    squares_carrier_vs_measurement: measurement != null && carrierSquares != null ? round1(carrierSquares - measurement) : null,
    squares_contractor_vs_measurement: measurement != null && contractorSquares != null ? round1(contractorSquares - measurement) : null,
    squares_carrier_vs_contractor: contractorSquares != null && carrierSquares != null ? round1(carrierSquares - contractorSquares) : null,
    rcv_carrier_vs_contractor: contractorRcv != null && carrierRcv != null ? Math.round((carrierRcv - contractorRcv) * 100) / 100 : null,
  };
}

function normalizeFlags(input) {
  const flags = blankFlags();
  const source = input && typeof input === 'object' ? input : {};
  for (const id of FLAG_IDS) flags[id] = flagValue(source[id]);
  return flags;
}

export function normalizeComparison(input) {
  const base = emptyComparison();
  const source = input && typeof input === 'object' ? input : {};
  const measurement = source.measurement && typeof source.measurement === 'object' ? source.measurement : {};
  const contractor = source.contractor && typeof source.contractor === 'object' ? source.contractor : {};
  const carrier = source.carrier && typeof source.carrier === 'object' ? source.carrier : {};
  base.measurement = {
    source: clip(measurement.source, 180),
    auto: measurement.auto === true,
    report_label: clip(measurement.report_label, 40),
    squares: inRange(measurement.squares, 100000),
    pitch: clip(measurement.pitch, 24),
    ridge_lf: inRange(measurement.ridge_lf, 10000000),
    hip_lf: inRange(measurement.hip_lf, 10000000),
    valley_lf: inRange(measurement.valley_lf, 10000000),
    eave_lf: inRange(measurement.eave_lf, 10000000),
    rake_lf: inRange(measurement.rake_lf, 10000000),
    waste_pct: inRange(measurement.waste_pct, 100),
  };
  base.contractor = {
    source: clip(contractor.source, 180),
    auto: contractor.auto === true,
    rcv: inRange(contractor.rcv, 1000000000),
    squares: inRange(contractor.squares, 100000),
    waste_pct: inRange(contractor.waste_pct, 100),
    flags: normalizeFlags(contractor.flags),
  };
  base.carrier = {
    source: clip(carrier.source, 180),
    auto: carrier.auto === true,
    rcv: inRange(carrier.rcv, 1000000000),
    acv: inRange(carrier.acv, 1000000000),
    deductible: inRange(carrier.deductible, 1000000000),
    recoverable_depreciation: inRange(carrier.recoverable_depreciation, 1000000000),
    non_recoverable_depreciation: inRange(carrier.non_recoverable_depreciation, 1000000000),
    squares: inRange(carrier.squares, 100000),
    flags: normalizeFlags(carrier.flags),
  };
  return base;
}

export function applyParsed(current, kind, parsed, filename) {
  const next = normalizeComparison(current);
  if (!parsed || typeof parsed !== 'object') return { comparison: next, changed: false };
  let bucket = null;
  if (MEASUREMENT_KINDS.has(kind)) bucket = 'measurement';
  else if (kind === 'estimate') bucket = 'contractor';
  else if (kind === 'carrier_estimate') bucket = 'carrier';
  else return { comparison: next, changed: false };

  const patch = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (key === 'flags') continue;
    if (value == null || value === '') continue;
    patch[key] = value;
  }
  if (parsed.flags && typeof parsed.flags === 'object') {
    const flags = { ...next[bucket].flags };
    let any = false;
    for (const id of FLAG_IDS) {
      if (parsed.flags[id] === true || parsed.flags[id] === false) {
        flags[id] = parsed.flags[id];
        any = true;
      }
    }
    if (any) patch.flags = flags;
  }
  if (Object.keys(patch).length === 0) return { comparison: next, changed: false };
  patch.source = clip(filename, 180);
  patch.auto = true;
  if (bucket === 'measurement') patch.report_label = reportLabelFor(kind, parsed.report_label || '');
  next[bucket] = { ...next[bucket], ...patch };
  return { comparison: normalizeComparison(next), changed: true };
}

export async function extractPdfText(buffer) {
  const { extractText, getDocumentProxy } = await import('unpdf');
  const bytes = new Uint8Array(buffer);
  const pdf = await getDocumentProxy(bytes);
  const result = await extractText(pdf, { mergePages: true });
  if (Array.isArray(result?.text)) return result.text.join('\n').trim();
  return String(result?.text || '').trim();
}
