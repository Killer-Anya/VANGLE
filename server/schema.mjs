/** Minimal JSON Schema 2020-12 subset validator for the checked-in output schema. */

function typeOf(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'number' && Number.isInteger(value)) return 'integer';
  return typeof value;
}

export function validateSchema(schema, value, path = '$') {
  const errors = [];
  const types = schema.type === undefined ? null : Array.isArray(schema.type) ? schema.type : [schema.type];
  if (types) {
    const actual = typeOf(value);
    if (!types.includes(actual) && !(actual === 'integer' && types.includes('number'))) {
      return [`${path}: expected ${types.join('|')}, got ${actual}`];
    }
  }
  if (schema.enum && !schema.enum.includes(value)) errors.push(`${path}: value is not in enum`);
  if (schema.const !== undefined && value !== schema.const) errors.push(`${path}: value does not match const`);
  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) errors.push(`${path}: too short`);
    if (schema.maxLength !== undefined && value.length > schema.maxLength) errors.push(`${path}: too long`);
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) errors.push(`${path}: non-finite number`);
    if (schema.minimum !== undefined && value < schema.minimum) errors.push(`${path}: below minimum`);
    if (schema.maximum !== undefined && value > schema.maximum) errors.push(`${path}: above maximum`);
  }
  if (Array.isArray(value)) {
    if (schema.maxItems !== undefined && value.length > schema.maxItems) errors.push(`${path}: too many items`);
    if (schema.minItems !== undefined && value.length < schema.minItems) errors.push(`${path}: too few items`);
    if (schema.items) value.forEach((item, i) => errors.push(...validateSchema(schema.items, item, `${path}[${i}]`)));
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const key of schema.required ?? []) if (!(key in value)) errors.push(`${path}: missing ${key}`);
    for (const [key, child] of Object.entries(value)) {
      if (schema.properties?.[key]) errors.push(...validateSchema(schema.properties[key], child, `${path}.${key}`));
      else if (schema.additionalProperties === false) errors.push(`${path}: unexpected property ${key}`);
    }
  }
  return errors;
}

const ALLOWED_METRICS = new Set(['leftElbow', 'rightElbow', 'leftShoulder', 'rightShoulder', 'leftHip', 'rightHip', 'leftKnee', 'rightKnee']);

/**
 * Beyond structural validation, reject fabricated evidence references, sources
 * and out-of-range timestamps. Knowledge sources may only come from `input.sources`.
 */
export function validateAnalysis(analysis, schema, input) {
  const errors = validateSchema(schema, analysis);
  if (errors.length) return errors;
  const evidenceIds = new Set(analysis.evidence.map((e) => e.id));
  if (evidenceIds.size !== analysis.evidence.length) errors.push('evidence ids must be unique');
  const sourceIds = new Set(analysis.sources.map((s) => s.id));
  if (sourceIds.size !== analysis.sources.length) errors.push('source ids must be unique');
  const suppliedSources = new Map((input.sources ?? []).map((s) => [s.id, s]));
  const duration = Number(input.clip?.durationSec ?? 0);
  const checkRefs = (label, refs) => {
    for (const ref of refs ?? []) if (!evidenceIds.has(ref)) errors.push(`${label}: unknown evidence reference ${ref}`);
  };
  for (const obs of analysis.observations) {
    checkRefs(`observation ${obs.id}`, obs.evidenceRefs);
    if (obs.kind === 'fact' && obs.evidenceRefs.length === 0) errors.push(`observation ${obs.id}: fact without evidence`);
    if (obs.timestampSec !== null && (obs.timestampSec < 0 || obs.timestampSec > duration + 0.5)) errors.push(`observation ${obs.id}: timestamp outside clip`);
    if (obs.metricId !== null && !ALLOWED_METRICS.has(obs.metricId)) errors.push(`observation ${obs.id}: unknown metricId`);
  }
  for (const issue of analysis.issues) {
    checkRefs(`issue ${issue.id}`, issue.evidenceRefs);
    if (issue.timestampSec !== null && (issue.timestampSec < 0 || issue.timestampSec > duration + 0.5)) errors.push(`issue ${issue.id}: timestamp outside clip`);
  }
  for (const rec of analysis.recommendations) checkRefs(`recommendation ${rec.id}`, rec.evidenceRefs);
  for (const ev of analysis.evidence) {
    if (ev.timestampSec !== null && (ev.timestampSec < 0 || ev.timestampSec > duration + 0.5)) errors.push(`evidence ${ev.id}: timestamp outside clip`);
    if (ev.metricId !== null && !ALLOWED_METRICS.has(ev.metricId)) errors.push(`evidence ${ev.id}: unknown metricId`);
    if (ev.sourceId !== null && !sourceIds.has(ev.sourceId)) errors.push(`evidence ${ev.id}: sourceId not declared in sources`);
    if (ev.kind === 'knowledge') {
      if (!ev.sourceId || !suppliedSources.has(ev.sourceId)) errors.push(`evidence ${ev.id}: knowledge evidence must cite a supplied source`);
      else if (suppliedSources.get(ev.sourceId).sourceType !== 'knowledge') errors.push(`evidence ${ev.id}: source is not knowledge`);
    }
  }
  for (const src of analysis.sources) {
    const supplied = suppliedSources.get(src.id);
    if (src.sourceType === 'knowledge') {
      if (!supplied || supplied.sourceType !== 'knowledge') errors.push(`source ${src.id}: fabricated knowledge source`);
      else {
        if (src.title !== supplied.title) errors.push(`source ${src.id}: title does not match supplied source`);
        if (src.locator !== supplied.locator) errors.push(`source ${src.id}: locator does not match supplied source`);
      }
    }
  }
  if (analysis.validation.insufficientData === false && input.evidenceQuality === 'insufficient') {
    errors.push('validation.insufficientData must be true when evidenceQuality is insufficient');
  }
  return errors;
}
