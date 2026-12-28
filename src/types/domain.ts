export const SCHEMA_VERSION = 1;

export type ThemePreference = 'system' | 'light' | 'dark';
export type HandPreference = 'right' | 'left' | 'unknown';
export type ModelTier = 'lite' | 'standard' | 'precision';
export type PoseBackend = 'GPU' | 'CPU' | 'unknown';

export type Landmark = {
  x: number;
  y: number;
  z: number;
  visibility: number;
  presence: number;
};

export type PoseFrame = {
  /** Actual media timestamp of the decoded video frame, in seconds. */
  time: number;
  /** Timestamp we asked the decoder to seek to; lets resumed runs skip exact samples. */
  requestedTime?: number;
  timestampSource?: 'rvfc' | 'seeked-fallback' | 'current-frame';
  detected: boolean;
  sidesRealigned?: boolean;
  landmarks: Landmark[] | null;
  /** Body-centred monocular 3D estimates, when available. */
  worldLandmarks?: Landmark[] | null;
};

export type MetricId =
  | 'leftElbow' | 'rightElbow'
  | 'leftShoulder' | 'rightShoulder'
  | 'leftHip' | 'rightHip'
  | 'leftKnee' | 'rightKnee';

export type MissingReason = 'missing' | 'low-confidence' | 'degenerate' | 'non-finite';

export type MetricSample = {
  time: number;
  /** Degrees in the 2D image plane. null means N/A, never fabricated. */
  value: number | null;
  confidence: number | null;
  reason?: MissingReason;
};

export type AnalysisStatus = 'idle' | 'running' | 'partial' | 'complete' | 'error';

export type PoseAnalysis = {
  status: AnalysisStatus;
  analysisKey: string;
  modelTier: ModelTier;
  modelPath: string;
  modelVersion: string;
  samplingFps: number;
  trackingStoppedAt?: number;
  backend: PoseBackend;
  startedAt: string;
  updatedAt: string;
  elapsedMs: number;
  frameCount: number;
  frames: PoseFrame[];
  metrics: Record<MetricId, MetricSample[]>;
  error?: string;
  canceled?: boolean;
};

export type VideoMeta = {
  videoId: string;
  name: string;
  mime: string;
  size: number;
  lastModified: number;
  duration: number;
  width: number;
  height: number;
  /** Nominal rate used only for labelled frame-step buttons; null/undefined falls back to 30. */
  nominalFps?: number;
  start: number;
  end: number;
  createdAt: string;
};

export type VideoBlobRecord = {
  id: string;
  blob: Blob;
  name: string;
  type: string;
  size: number;
  lastModified: number;
  createdAt: string;
};

export type Athlete = {
  id: string;
  name: string;
  hand: HandPreference;
  level: 'beginner' | 'intermediate' | 'advanced' | 'unknown';
  position: string;
};

export const EVENT_TYPES = [
  'approach-start', 'penultimate-contact', 'last-step-contact', 'takeoff',
  'max-backswing', 'contact', 'first-landing', 'deceleration-end',
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export type KeyEvent = {
  id: string;
  type: EventType;
  time: number;
  createdAt: string;
};

export type Annotation = {
  id: string;
  time: number;
  text: string;
  createdAt: string;
};

export type CompareSettings = {
  linked: boolean;
  offsetSec: number;
  mirror: boolean;
  anchorType: EventType | null;
  normalized: boolean;
  referenceOpacity: number;
};

export type MotionAction = 'spike' | 'receive' | 'block' | 'serve';
export type MotionClip = {
  action: MotionAction;
  number: string;
  target: { x: number; y: number; time: number };
  sourceStart: number;
  sourceEnd: number;
  extracted: boolean;
};
export type Project = {
  motion?: MotionClip;
  schemaVersion: typeof SCHEMA_VERSION;
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  athlete: Athlete;
  current: VideoMeta;
  reference?: VideoMeta;
  events: KeyEvent[];
  referenceEvents: KeyEvent[];
  annotations: Annotation[];
  analysis?: PoseAnalysis;
  referenceAnalysis?: PoseAnalysis;
  compare: CompareSettings;
  notes: string;
  aiAnalyses?: AIAnalysisRecord[];
};

export type AIAnalysisRecord = {
  requestId: string;
  createdAt: string;
  provider: string;
  model: string;
  modelVersion: string;
  simulated: boolean;
  billing: {
    promptTokens: number; cachedInputTokens: number; completionTokens: number;
    inputCostMicros: number; outputCostMicros: number; apiCostMicros: number;
    platformFeeMicros: number; totalMicros: number; reservedMicros: number; currency: string;
  };
  result?: import('./ai').AIAnalysisResult;
  quote?: import('./ai').AIQuote;
  error?: { code: string; message: string } | null;
};

export type AppSettings = {
  theme: ThemePreference;
  reduceMotion: boolean;
  defaultSamplingFps: number;
  defaultModelTier: ModelTier;
  defaultAthleteName: string;
  defaultHand: HandPreference;
  defaultAthleteLevel: Athlete['level'];
  defaultAthletePosition: string;
  aiUploadConsent: boolean;
  onboardingAcceptedAt: string | null;
};

export const DEFAULT_COMPARE: CompareSettings = {
  linked: true, offsetSec: 0, mirror: false, anchorType: null,
  normalized: false, referenceOpacity: 0.72,
};

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'light', reduceMotion: false, defaultSamplingFps: 12, defaultModelTier: 'standard',
  defaultAthleteName: '', defaultHand: 'right', defaultAthleteLevel: 'unknown', defaultAthletePosition: '',
  aiUploadConsent: false, onboardingAcceptedAt: null,
};
