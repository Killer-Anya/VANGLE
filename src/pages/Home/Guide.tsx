import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Dialog } from '@/design-system';
import { Icon } from '@/app/Icon';
import s from './HomePage.module.css';

const tips = [
  ['保留完整动作', '从准备动作剪到落地或回位，每段最长 30 秒。'],
  ['拍清球衣号码', '从斜前方或斜后方拍摄，确保起点能看到球员的躯干。'],
  ['让全身留在画面里', '固定机位，为起跳和横向移动留出空间，尽量避开队友遮挡。'],
  ['保持相近视角', '回顾不同日期的训练时，使用相似的拍摄位置和角度。'],
];

function Diagram({ index }: { index: number }) {
  const accent = 'var(--accent)';
  return (
    <svg
      className={s.diagram}
      viewBox="0 0 76 54"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.35"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {index === 0 && (
        <>
          <rect
            x="3"
            y="11"
            width="69"
            height="32"
            rx="5"
            strokeWidth="1.7"
            stroke="currentColor"
            opacity=".4"
          />
          <path d="M10 17v2m0 16v2m56-20v2m0 16v2" opacity=".5" />
          <rect x="18" y="8" width="40" height="38" rx="5" fill="var(--surface)" />
          <path d="M19 17v20M57 17v20" stroke={accent} strokeWidth="5" />
          <path d="M34.5 21.5 43 27l-8.5 5.5z" fill="currentColor" />
        </>
      )}
      {index === 1 && (
        <>
          <path d="M14 16V9q0-5 5-5h7M50 4h7q5 0 5 5v7M14 38v7q0 5 5 5h7m24 0h7q5 0 5-5v-7" stroke={accent} />
          <path d="m31 11-8 3-4 10 7 3 2-4v20h20V23l2 4 7-3-4-10-8-3c-2 7-12 7-14 0Z" fill="var(--surface)" />
          <path d="M35 24h7l-5 11" strokeWidth="3" />
        </>
      )}
      {index === 2 && (
        <>
          <path
            d="M12 39c-7 9 15 11 27 10 20-1 30-7 25-11"
            stroke="currentColor"
            opacity=".35"
            strokeWidth="1.7"
            strokeDasharray="3.5 4"
          />
          <path d="m18 5 6 14 13-4 11 3 13-6M37 15l-5 14-12 2-4 11m16-13 12 4 4 11" strokeWidth="3.1" />
          {[
            [18, 5],
            [24, 19],
            [37, 15],
            [48, 18],
            [61, 12],
            [32, 29],
            [20, 31],
            [16, 42],
            [44, 33],
            [48, 44],
          ].map(([x, y]) => (
            <circle
              key={x + '_' + y}
              cx={x}
              cy={y}
              r="3.3"
              fill={accent}
              stroke="var(--surface)"
              strokeWidth="1.25"
            />
          ))}
        </>
      )}
      {index === 3 && (
        <>
          <path d="M9 6v36q0 4 4 4h54" />
          <path d="M19 40v-8m13 8V21m13 19V27m14 13V14" opacity=".13" strokeWidth="7" strokeLinecap="butt" />
          <path d="m17 30 15-13 13 7L63 7" strokeWidth="2.8" />
          {[
            [17, 30],
            [32, 17],
            [45, 24],
            [63, 7],
          ].map(([x, y]) => (
            <circle
              key={x + '_' + y}
              cx={x}
              cy={y}
              r="3.8"
              fill={accent}
              stroke="var(--surface)"
              strokeWidth="1.4"
            />
          ))}
        </>
      )}
    </svg>
  );
}

export function Guide() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={s.tipsButton} onClick={() => setOpen(true)}>
        <Icon name="video" size={18} /> 拍摄建议
      </button>
      <Dialog open={open} size="sm" title="拍摄建议" onClose={() => setOpen(false)}
        footer={<><Link to="/docs">使用指南</Link><Button onClick={() => setOpen(false)}>知道了</Button></>}>
        <ul className={s.tips}>
          {tips.map(([name, description], index) => (
            <li key={name}>
              <Diagram index={index} />
              <div><strong>{name}</strong><p>{description}</p></div>
            </li>
          ))}
        </ul>
      </Dialog>
    </>
  );
}
