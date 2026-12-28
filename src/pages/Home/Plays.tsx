import { Link } from 'react-router-dom';
import { Icon } from '@/app/Icon';
import { Guide } from './Guide';
import s from './HomePage.module.css';

const plays = [
  ['spike', '扣球', 'Spike'],
  ['block', '拦网', 'Block'],
  ['receive', '接一传', 'Receive'],
  ['occlusion', '遮挡测试', 'Occlusion'],
] as const;
type Clip = (typeof plays)[number][0];

function Ball({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(21)`}>
      <circle r="14.8" fill="#ff5418" />
      {[0, 120, 240].map((angle) => (
        <path key={angle} transform={`rotate(${angle})`} d="M0 0 Q-4 -7 0 -15 M5 -14 Q2 -7 10 4"
          stroke="#fff9ec" strokeWidth="1.2" fill="none" />
      ))}
    </g>
  );
}

// The number is part of the jersey so the lettering follows the body angle.
function Jersey({ transform }: { transform: string }) {
  return (
    <path transform={transform} d="M0 4 1 1H8L7 7 0 13V15H7M12 1H20L13 16"
      stroke="var(--jersey, #fffbf3)" fill="none" strokeLinejoin="bevel" strokeWidth="3.3" />
  );
}
function Net() {
  return (
    <g transform="translate(0 95) rotate(-5)" stroke="currentColor" fill="none" strokeOpacity=".25">
      <path d="M-20 0H370" strokeWidth="5" />
      {[13, 26, 39, 52, 65, 78].map(y => <path key={y} d={`M-20 ${y}H370`} />)}
      {Array.from({ length: 29 }, (_, i) => <path key={i} d={`M${i * 13} 0V78`} />)}
    </g>
  );
}

function Spike() {
  return (
    <>
      <g stroke="currentColor" strokeOpacity=".17" transform="rotate(-42 220 95)">
        {Array.from({ length: 14 }, (_, i) => <path key={i} d={`M-20 ${42 + i * 8}h${195 + i * 9}`} />)}
      </g>
      <path d="M301 53 329 48V162L80 208Z" fill="currentColor" opacity=".045" />
      <g fill="currentColor">
        <path d="M185 82Q173 85 157 78L133 64 130 57 125 52Q122 52 124 57L115 52Q112 52 115 55L121 61 113 58Q110 59 115 63L123 68 131 70 152 90Q165 99 184 99Z" />
        <path d="M220 70Q231 60 235 47L247 24 246 15Q246 10 249 17L251 20 256 12Q259 11 258 16L256 20 262 15Q265 14 263 19L257 27 253 31Q247 47 246 51L236 77 225 87Z" />
        <path d="M205 81 209 67Q203 62 204 54L202 51 206 47 205 44 210 45Q221 37 227 48L226 52 228 58 225 59 224 66Q222 69 217 67L218 76Z" />
        <path d="M169 81 193 74 206 72Q215 75 218 70L226 65Q235 73 239 82L226 98 222 94Q209 110 209 124L205 128 207 134 171 122 176 116 175 110 181 98 171 98Q176 90 169 81Z" />
        <path d="M175 117Q190 127 205 127L218 154 211 160 220 179 212 204 190 192 195 178 185 153 180 171 173 170Q167 179 163 184H137L151 160 143 157Q156 128 175 117Z" />
      </g>
      <path d="M179 118 206 126M168 89 163 96M227 67 237 78M162 155 177 162"
        fill="none" stroke="var(--paper)" strokeWidth="2" />
      <Jersey transform="translate(193 84) rotate(14) skewX(-10)" />
      <Ball x={277} y={26} />
    </>
  );
}

function Blocker({ number = true }: { number?: boolean }) {
  return (
    <g fill="currentColor">
      <path d="M201 98Q185 85 183 64L168 30 155 19Q151 13 159 17L163 20 160 9Q160 4 163 9L168 18 168 5Q170 2 171 7L173 18 176 8Q179 7 179 11L177 23 181 18Q186 15 183 21L179 31 194 56 204 77 213 88Z" />
      <path d="M236 95Q255 91 260 64L273 31 284 21Q288 17 285 16L279 19 285 8Q284 4 281 9L275 17 277 6Q276 2 274 7L269 18 268 7Q266 3 265 9L264 22 259 16Q256 15 257 20L262 31 248 55 234 81Z" />
      <path d="M210 85 213 78 210 70 208 69 208 64 209 62 208 55 213 52 214 49 218 50Q236 46 234 62L236 65 234 71 232 70 230 78 233 85Z" />
      <path d="M189 91 200 74 212 80Q221 86 231 80L241 74 254 91 244 101 240 98 241 116 238 129 242 143 203 143 206 130 202 109 201 97 199 101Z" />
      <path d="M203 138H241L252 167 248 168 253 191H229L222 155 214 192H191L197 169 191 167Z" />
      <path d="M200 77 192 90M242 78 251 90M205 138H241M211 82Q221 89 232 82M195 164 212 167M231 167 248 164" fill="none" stroke="var(--paper)" strokeWidth="2" />
      {number && <Jersey transform="translate(210 94) scale(1.12)" />}
    </g>
  );
}

function Receive() {
  return (
    <>
      <g stroke="currentColor" strokeOpacity=".19">
        <path d="M0 146H325M295 146 208 182M233 146 146 182" strokeWidth="3.5" />
        {Array.from({ length: 10 }, (_, i) => <path key={i} d={`M${290 - i * 6} ${42 + i * 8}h100`} />)}
      </g>
      <g fill="currentColor">
        <path d="M197 76 190 72Q188 58 176 61L168 64 169 68 165 72 167 74 164 80 168 81 170 87 176 86 181 93Z" />
        <path d="M200 78 172 100 141 105 131 103 122 106Q114 111 122 111L132 114 143 112 178 112Q182 112 208 95Z" />
        <path d="M178 88 194 74Q209 67 225 78L248 95 244 102 234 119 218 106 207 102 200 104 186 110 174 98Z" />
        <path d="M247 94Q258 95 263 106L268 119 263 122 276 137 295 166 310 172 316 181 283 181Q261 151 242 145L237 137 229 144 212 132 198 149 220 182H198L173 155Q169 148 179 137L208 113 215 118Z" />
        <path d="M202 88 174 105 140 108 130 105 119 109Q116 112 124 114L134 116 145 115 179 116 206 105Z" />
      </g>
      <path d="M144 108 174 105 197 91M227 117 245 99M180 149 193 141M258 133 249 143M185 82 195 79M181 101 190 108"
        fill="none" stroke="var(--paper)" strokeWidth="2" />
      <Jersey transform="translate(208 77) rotate(23) skewX(17) scale(.77)" />
      <Ball x={129} y={85} />
    </>
  );
}

function Poster({ clip }: { clip: Clip }) {
  return (
    <svg aria-hidden="true" className={s.poster} viewBox="0 0 324 182" fill="none">
      {clip === 'spike' ? <Spike /> : clip === 'receive' ? <Receive /> : (
        <>
          <Net />
          <Blocker />
          {clip === 'occlusion' && (
            <g transform="translate(48 42) rotate(12 224 127) scale(.95)" color="#7a7d83">
              <Blocker number={false} />
            </g>
          )}
          {clip === 'block' ? <Ball x={194} y={29} /> : <Ball x={234} y={24} />}
        </>
      )}
    </svg>
  );
}

export function Plays() {
  return (
    <section className={s.section} aria-labelledby="demo-title">
      <header>
        <h2 id="demo-title"><span className={s.number}><i>#</i>27</span>实战示例</h2>
        <Guide />
      </header>
      <div className={s.plays}>
        {plays.map(([clip, title, en]) => (
          <Link key={clip} className={s.play} data-clip={clip} to={`/app/demo?clip=${clip}`} aria-label={clip === 'occlusion' ? '遮挡测试（拦网）' : title}>
            <Poster clip={clip} />
            <div className={s.legend}>
              <strong>{title}</strong>
              <small lang="en">{en}</small>
            </div>
            <span className={s.watch}><Icon name="play" size={14} /></span>
          </Link>
        ))}
      </div>
    </section>
  );
}
