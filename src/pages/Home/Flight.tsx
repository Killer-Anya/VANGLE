import s from './HomePage.module.css';

// Curved panels drawn in polar sectors. The unprinted spaces are the seams.
const panel = 'M0 -300A300 300 0 0 1 259.81 150C202.04 60.06 103.61 -9.46 0 0C-60 -85 -49 -205 0 -300Z';
function Grain() {
  return (
    <g fill="none" stroke="currentColor">
      {Array.from({ length: 44 }, (_, i) => {
        const t = i / 43;
        return <path key={i} d={`M${-220 + 580 * t} -355 q-130 310 216 595`} strokeWidth={2.5 + 9 * (1 - t)} />;
      })}
    </g>
  );
}
export function Flight() {
  return (
    <svg className={s.picture} aria-hidden viewBox="0 0 1942 809" fill="none">
      <defs>
        <clipPath id="flight-panel">
          <path d={panel} />
        </clipPath>
        <linearGradient id="speed" gradientUnits="userSpaceOnUse" x1="890" y1="795" x2="1540" y2="100%">
          <stop stopColor="#141619" stopOpacity="0" />
          <stop offset="1" stopColor="#141619" />
        </linearGradient>
      </defs>
      <g transform="translate(1480 380) rotate(-30)">
        <g stroke="url(#speed)" transform="translate(-1480 -380)">
          {Array.from({ length: 27 }, (_, i) => (
            <path
              key={i}
              d={`M${380 + 18 * i} ${130 + 20 * i} H1490`}
              strokeWidth={1 + 2.5 * Math.sin(i / 8)}
            />
          ))}
        </g>
        <circle r="312" fill="#efefeb" />
        <g transform="rotate(11)">
          <path d={panel} fill="#ff5216" />
          <g transform="rotate(120)" clipPath="url(#flight-panel)">
            <Grain />
          </g>
          <path transform="rotate(240)" d={panel} fill="currentColor" />
          {[0, 120, 240].map((deg) => (
            <g transform={`rotate(${deg})`} key={deg} stroke="#efefeb" strokeWidth="11">
              <path d="M0 -305C-49 -205 -60 -85 0 0" />
              {deg !== 120 && <path clipPath="url(#flight-panel)" d="M84 -310C33 -184 57 -106 219 98" />}
            </g>
          ))}
        </g>
      </g>
    </svg>
  );
}
