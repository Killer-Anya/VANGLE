import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Icon } from '@/app/Icon';
import type { Landmark, MetricId, PoseFrame } from '@/types/domain';
import { Replay } from './Replay';
import samples from './demo.json';
import s from './Analysis.module.css';
import r from './Replay.module.css';

type Clip = keyof typeof samples;
const options: Record<Clip, { name: string; joint: MetricId; at: number; marks: [string, number][] }> = {
  spike: {
    name: '扣球',
    joint: 'rightElbow',
    at: 3,
    marks: [
      ['起跳', 2.88],
      ['引臂', 3.1],
      ['触球附近', 3.334],
      ['落地', 3.8],
    ],
  },
  block: {
    name: '拦网',
    joint: 'rightShoulder',
    at: 3.3,
    marks: [
      ['并步', 2.63],
      ['起跳', 3.1],
      ['伸臂', 3.365],
      ['落地', 3.8],
    ],
  },
  receive: {
    name: '接一传',
    joint: 'rightKnee',
    at: 2.9,
    marks: [
      ['准备', 1.85],
      ['屈膝', 2.9],
      ['接球附近', 3.4],
      ['移动', 4.46],
    ],
  },
  occlusion: {
    name: '遮挡测试',
    joint: 'rightShoulder',
    at: 1,
    marks: [
      ['交叉前', 0.7],
      ['遮挡开始', 1.268],
      ['交叉后', 2.1],
    ],
  },
};
function decode(clip: Clip) {
  const source = samples[clip];
  const frames: PoseFrame[] = source.frames.map((row) => {
    const time = row[0] / 1000;
    const read = (offset: number): Landmark[] =>
      Array.from({ length: 17 }, (_, i) => {
        const k = i * 7 + 1,
          j = k + offset;
        return {
          x: row[j] / 1e5,
          y: row[j + 1] / 1e5,
          z: row[j + 2] / 1e5,
          visibility: row[k + 6] / 1e5,
          presence: row[k + 6] / 1e5,
        };
      });
    const detected = row.length === 120;
    return {
      time,
      detected,
      landmarks: detected ? read(0) : null,
      worldLandmarks: detected ? read(3) : null,
    };
  });
  return { frames, samplingFps: 12, trackingStoppedAt: source.stop ?? undefined };
}

export function DemoPage() {
  const [search, change] = useSearchParams();
  const id = search.get('clip');
  const clip: Clip = id && Object.hasOwn(options, id) ? (id as Clip) : 'spike';
  const info = options[clip];
  const analysis = useMemo(() => decode(clip), [clip]);
  return (
    <article className={s.page}>
      <header className={s.top + ' ' + r.header}>
        <Link className={s.back} to="/" aria-label="返回首页">
          <Icon name="left" />
        </Link>
        <h1>
          <i>#</i>27 <span>实战示例</span>
        </h1>
        <nav className={r.switcher} aria-label="示例动作">
          {(Object.keys(options) as Clip[]).map((key) => (
            <button
              key={key}
              aria-pressed={clip === key}
              onClick={() => change({ clip: key }, { replace: true })}
            >
              {options[key].name}
            </button>
          ))}
        </nav>
      </header>
      <Replay
        key={clip}
        analysis={analysis}
        src={import.meta.env.VITE_LOCAL_REPLAY === 'true' ? '/api/local-video/27/' + clip + '.mp4' : ''}
        demo
        start={0}
        end={6.1}
        width={1920}
        height={1080}
        initial={info.at}
        joint={info.joint}
        marks={info.marks}
      />
      <div className={s.links}>
        <Link to="/">
          分析我的视频 <Icon name="arrow" size={17} />
        </Link>
        <Link to="/methodology">了解测量方法</Link>
      </div>
    </article>
  );
}
