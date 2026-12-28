import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ApiError } from './errors.mjs';
import { ROOT } from './config.mjs';

const METRIC_IDS = ['leftElbow', 'rightElbow', 'leftShoulder', 'rightShoulder', 'leftHip', 'rightHip', 'leftKnee', 'rightKnee'];
const EVENT_TYPES = ['approach-start', 'penultimate-contact', 'last-step-contact', 'takeoff', 'max-backswing', 'contact', 'first-landing', 'deceleration-end'];
const LIMITATIONS = [
  '仅基于用户端二维画面测量摘要；单目二维投影不等于三维关节角。',
  '没有相机标定、球轨迹或测力台，不能给出精确身高、速度、位移、GRF、力矩或肌力。',
  '不确定是否存在遮挡、拍摄角度偏差或低置信度；低置信帧已按 N/A 排除。',
  '本分析是运动表现辅助，不是医学诊断；不保证训练效果。',
];

function cleanText(value, max, label) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw new ApiError(400, 'INVALID_INPUT', `${label} must be a string`);
  // Strip control chars except newline/tab, normalise whitespace, cap length.
  const text = value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').replace(/\r\n?/g, '\n').trim();
  if (text.length > max) throw new ApiError(400, 'INPUT_TOO_LONG', `${label} exceeds ${max} characters`);
  return text;
}

function finiteOrNull(value, label) {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new ApiError(400, 'INVALID_INPUT', `${label} must be finite or null`);
  return value;
}

function normalizeEvent(raw, duration) {
  if (!raw || typeof raw !== 'object') return null;
  if (!EVENT_TYPES.includes(raw.type)) return null;
  const timeSec = finiteOrNull(raw.timeSec, 'event.timeSec');
  if (timeSec === null || timeSec < 0 || timeSec > duration + 0.5) return null;
  return { type: raw.type, timeSec: Number(timeSec.toFixed(3)) };
}

function normalizeMetric(raw) {
  if (!raw || typeof raw !== 'object' || !METRIC_IDS.includes(raw.id)) return null;
  const out = { id: raw.id };
  for (const key of ['current', 'min', 'max']) out[key] = finiteOrNull(raw[key], `metric.${key}`);
  for (const key of ['minTimeSec', 'maxTimeSec', 'confidence']) out[key] = finiteOrNull(raw[key], `metric.${key}`);
  out.coverage = finiteOrNull(raw.coverage, 'metric.coverage');
  out.dataType = 'Calculated (2D projection)';
  return out;
}

export function loadKnowledgeForAi() {
  const seedPath = path.join(ROOT, 'knowledge-base/public/seed.json');
  if (!fs.existsSync(seedPath)) return [];
  try {
    const seed = JSON.parse(fs.readFileSync(seedPath, 'utf8'));
    return (seed.entries ?? []).filter((e) =>
      e.reviewStatus === 'approved' && (e.rights === 'Licensed' || e.rights === 'Original') && e.aiContextAllowed === true,
    ).slice(0, 8).map((e) => ({ id: e.id, title: e.title, locator: e.locator, sourceType: 'knowledge', reviewStatus: e.reviewStatus, excerpt: String(e.summary ?? '').slice(0, 1200) }));
  } catch { return []; }
}

/**
 * Convert untrusted client summary into a tight whitelist. Never includes video,
 * keypoints, filenames, raw blobs or arbitrary prompt text beyond the user question.
 */
export function normalizeAnalysisInput(raw, policy) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new ApiError(400, 'INVALID_INPUT', 'input must be an object');
  const clip = raw.clip && typeof raw.clip === 'object' ? raw.clip : {};
  const duration = finiteOrNull(clip.durationSec, 'clip.durationSec');
  if (duration === null || duration < 0) throw new ApiError(400, 'INVALID_INPUT', 'clip.durationSec is required');
  const events = (Array.isArray(raw.events) ? raw.events : []).slice(0, 24).map((e) => normalizeEvent(e, duration)).filter(Boolean);
  const metrics = (Array.isArray(raw.metrics) ? raw.metrics : []).slice(0, 16).map(normalizeMetric).filter(Boolean);
  for (const m of metrics) {
    if (m.confidence !== null) m.confidence = Math.min(1, Math.max(0, m.confidence));
    if (m.coverage !== null) m.coverage = Math.min(1, Math.max(0, m.coverage));
    for (const key of ['minTimeSec', 'maxTimeSec']) if (m[key] !== null && (m[key] < 0 || m[key] > duration + 0.5)) m[key] = null;
  }
  let reference = null;
  if (raw.reference && typeof raw.reference === 'object') {
    const r = raw.reference;
    const rDur = finiteOrNull(r.durationSec, 'reference.durationSec');
    if (rDur !== null && rDur >= 0) {
      reference = {
        durationSec: rDur,
        events: (Array.isArray(r.events) ? r.events : []).slice(0, 24).map((e) => normalizeEvent(e, rDur)).filter(Boolean),
        metrics: (Array.isArray(r.metrics) ? r.metrics : []).slice(0, 16).map(normalizeMetric).filter(Boolean),
        timingOffsetSec: finiteOrNull(r.timingOffsetSec, 'reference.timingOffsetSec'),
        mirrored: Boolean(r.mirrored),
        note: '参考为另一段用户提供的动作；对齐仅为手动锚点同步，不是高精度时间对齐。',
      };
    }
  }
  const valid = metrics.filter((m) => m.current !== null || m.min !== null);
  const avgCoverage = metrics.length ? metrics.reduce((a, m) => a + (m.coverage ?? 0), 0) / metrics.length : 0;
  const highConfidence = valid.filter((m) => (m.confidence ?? 0) >= 0.5).length;
  const evidenceQuality = highConfidence >= 3 && avgCoverage >= 0.35 ? (highConfidence >= 5 ? 'sufficient' : 'limited') : 'insufficient';
  const athleteRaw = raw.athlete && typeof raw.athlete === 'object' ? raw.athlete : {};
  const hand = ['left', 'right', 'unknown'].includes(athleteRaw.hand) ? athleteRaw.hand : 'unknown';
  const level = ['beginner', 'intermediate', 'advanced', 'unknown'].includes(athleteRaw.level) ? athleteRaw.level : 'unknown';
  return {
    question: cleanText(raw.question, 700, 'question') || '请基于这些二维测量摘要，指出需要人工复核的动作要点，并说明证据限制。',
    clip: { durationSec: Number(duration.toFixed(3)), startSec: finiteOrNull(clip.startSec, 'clip.startSec') ?? 0, endSec: finiteOrNull(clip.endSec, 'clip.endSec') ?? Number(duration.toFixed(3)) },
    athlete: { displayName: cleanText(athleteRaw.displayName, 40, 'athlete.displayName') || '未命名运动员', hand, level },
    events, metrics, reference,
    notes: cleanText(raw.notes, 1200, 'notes'),
    evidenceQuality,
    sources: loadKnowledgeForAi(),
    limitations: LIMITATIONS,
  };
}

export function inputHash(input) {
  return crypto.createHash('sha256').update(JSON.stringify(input)).digest('hex');
}
