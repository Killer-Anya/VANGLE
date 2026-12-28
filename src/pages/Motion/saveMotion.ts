import { SCHEMA_VERSION, DEFAULT_COMPARE, type AppSettings, type Project } from '@/types/domain';
import { createAthlete } from '@/design-system/components/AthleteSelector';
import { readVideoMetadata, videoFileNameWithoutExtension } from '@/features/video/videoUtils';
import { saveClip } from '@/storage/db';
import { uid, nowIso } from '@/utils/ids';
import type { ClipDraft } from './ClipEditor';
import { ACTIONS } from './motion';

export async function saveMotion(
  file: File,
  draft: ClipDraft,
  settings: AppSettings,
  extracted: boolean,
  signal: AbortSignal,
) {
  const meta = await readVideoMetadata(file);
  const at = nowIso(),
    videoId = uid('vid_');
  const { action, number, target, start, end } = draft;
  const athlete = {
    ...createAthlete(settings.defaultAthleteName, settings.defaultHand),
    level: settings.defaultAthleteLevel,
    position: settings.defaultAthletePosition,
  };
  const project: Project = {
    schemaVersion: SCHEMA_VERSION,
    id: uid('prj_'),
    createdAt: at,
    updatedAt: at,
    name: ('#' + number + ' ' + ACTIONS[action] + ' · ' + videoFileNameWithoutExtension(file.name)).slice(
      0,
      80,
    ),
    athlete,
    events: [],
    referenceEvents: [],
    annotations: [],
    compare: { ...DEFAULT_COMPARE },
    notes: '',
    aiAnalyses: [],
    motion: {
      action,
      number,
      sourceStart: start,
      sourceEnd: end,
      extracted,
      target: { ...target, time: extracted ? 0 : start },
    },
    current: {
      ...meta,
      videoId,
      name: file.name,
      mime: file.type,
      size: file.size,
      lastModified: file.lastModified,
      createdAt: at,
      nominalFps: 30,
      start: extracted ? 0 : start,
      end: extracted ? meta.duration : end,
    },
  };
  signal.throwIfAborted();
  await saveClip(project, {
    id: videoId,
    blob: file,
    name: file.name,
    type: file.type,
    size: file.size,
    lastModified: file.lastModified,
    createdAt: at,
  });
  return project;
}
