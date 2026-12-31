// Display only. Never use the translated text as an API value or classification.
export type TranslateEvent = (key: string) => string;

const types = new Map(
  Object.entries({
    obstructive: 'obstructive',
    central: 'central',
    hypopnea: 'hypopnea',
    apnea: 'apnea',
    'clear airway': 'clearAirway',
    rera: 'rera',
    csr: 'csr',
    'flow limitation': 'flowLimitation',
    'periodic breathing': 'periodicBreathing',
    'large leak': 'largeLeak',
    'vibratory snore': 'vibratorySnore',
    desaturation: 'desaturation',
    other: 'other',
  }),
);

const aliases = new Map(
  Object.entries({
    'obstructive apnea': 'obstructive',
    'central apnea': 'central',
    'clear airway apnea': 'clearAirway',
    clearairway: 'clearAirway',
    'unclassified apnea': 'apnea',
    'cheyne-stokes respiration': 'csr',
    'respiratory effort related arousal': 'rera',
    'respiratory effort-related arousal': 'rera',
  }),
);

const annotations = new Map(
  Object.entries({
    'bmc apnea, not classified by the machine': 'bmc',
    'bmc apnea not classified': 'bmc',
    'central hypopnea': 'centralH',
    'obstructive hypopnea': 'obstructiveH',
    'csr start': 'csrStart',
    'csr end': 'csrEnd',
    'recording starts': 'recording',
    arousal: 'arousal',
    'flow-derived apnea': 'flowApnea',
    'flow-derived hypopnea, with a desaturation': 'flowHypopnea',
    'hypopnea (machine variant 0x0b, not in ahi)': 'variant',
    'sefam apnea (det bit 2)': 'sefamA',
    'sefam hypopnea, obstructive (det bits 4 and 7)': 'sefamO',
    'sefam hypopnea, central (det bit 4)': 'sefamC',
  }),
);

export function eventLabel(raw: string, tr: TranslateEvent, chinese: boolean, legend = false): string {
  if (!chinese && !legend) return raw;
  const name = (raw || '').toLowerCase();
  const normalized = chinese ? name.trim().replace(/[_\s]+/g, ' ') : name;
  const key = types.get(normalized) ?? (chinese ? aliases.get(normalized) : undefined);
  if (key) return tr('sessionDetail.eventType.' + key);
  return chinese && normalized === 'unknown' ? tr('events.display.unknown') : raw;
}

function annotation(raw: string, tr: TranslateEvent): string {
  const value = raw.trim().toLowerCase();
  const key = annotations.get(value);
  if (key) return tr('events.display.' + key);
  const prisma = /^prisma respeventid (\d+) \((therapy start|therapy end|meaning open)\)$/.exec(value);
  if (prisma) {
    const meaning =
      prisma[2] === 'therapy start'
        ? 'startTherapy'
        : prisma[2] === 'therapy end'
          ? 'endTherapy'
          : 'open';
    return 'prisma RespEventID ' + prisma[1] + '（' + tr('events.display.' + meaning) + '）';
  }
  const resvent = /^resvent id (\d+)$/.exec(value);
  if (resvent) return 'Resvent ' + tr('events.display.id') + ' ' + resvent[1];
  return eventLabel(raw, tr, true);
}

const fields = new Map(
  Object.entries({
    nadir: 'nadir',
    depth: 'depth',
    baseline: 'baseline',
    spo2: 'spo2',
    duration_seconds: 'durationSeconds',
    source: 'source',
    pressure: 'pressure',
    leak: 'leak',
    event_id: 'id',
    description: 'description',
    subtype: 'subtype',
  }),
);

/** Only known fields and complete device phrases are translated. No HTML or substring replacement. */
export function eventDetails(raw: string | null, tr: TranslateEvent, chinese: boolean): string {
  if (!raw) return '';
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return chinese ? annotation(raw, tr) : raw;
  }
  if (!chinese && data !== null)
    return Object.entries(Object(data))
      .map(([k, v]) => k + ': ' + v)
      .join(', ');
  if (!data || typeof data !== 'object' || Array.isArray(data)) return raw;
  const entries = Object.entries(data);
  const label = (k: string) => {
    const field = fields.get(k);
    if (field) return 'events.display.' + field;
    if (k === 'event_type' || k === 'type') return 'events.table.type';
    if (k === 'duration') return 'events.table.duration';
    return '';
  };
  // Preserve unfamiliar payloads byte for byte, including nested data and identifiers.
  if (
    !entries.length ||
    entries.some(
      ([k, v]) =>
        (typeof v === 'number' && (!Number.isFinite(v) || Math.abs(v) > Number.MAX_SAFE_INTEGER)) ||
        !label(k) ||
        (v !== null && typeof v === 'object'),
    )
  )
    return raw;
  return entries
    .map(([k, v]) => {
      let text = String(v);
      if (typeof v === 'string' && ['type', 'event_type', 'description', 'subtype'].includes(k))
        text = annotation(v, tr);
      if (typeof v === 'number' && Number.isFinite(v)) {
        if (k === 'nadir') text += '%';
        if (k === 'depth') text += ' ' + tr('events.display.percentPoints');
      }
      return tr(label(k)) + '：' + text;
    })
    .join('，');
}

export function eventDuration(
  value: string | number | null,
  tr: TranslateEvent,
  chinese: boolean,
): string {
  const s = Math.round(Number(value));
  if (!Number.isFinite(s) || s <= 0) return '-';
  const minutes = s >= 60 ? Math.floor(s / 60) + (chinese ? tr('events.display.minute') : 'm ') : '';
  return minutes + (s % 60) + (chinese ? tr('events.display.second') : 's');
}
