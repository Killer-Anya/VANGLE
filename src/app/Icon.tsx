const strokes = {
  left: 'm14.8 5.7-6.3 6.3 6.3 6.3', right: 'm9 5.7 6.3 6.3L9 18.3',
  down: 'm6 9 6 6 6-6', close: 'M6 6l12 12M18 6 6 18', plus: 'M12 4v16M4 12h16', minus: 'M4 12h16',
  check: 'm4 12 5 5L20 6', upRight: 'M5 19 19 5M6 5h13v13', arrow: 'M3 12h18m-7-7 7 7-7 7',
  play: 'M6.5 4.4q0-1.3 1.1-.6l12.2 7.5q1.2.7 0 1.4L7.6 20.2q-1.1.7-1.1-.6Z', pause: 'M6.4 4h3v16h-3zM14.6 4h3v16h-3z',
  forward: 'm4 5 9 7-9 7zM18 5v14', rewind: 'm20 5-9 7 9 7zM6 5v14',
  cut: 'M8 16 20 4M8 8l12 12M9 6.5a3 3 0 1 1-6 0 3 3 0 0 1 6 0M9 17.5a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  expand: 'M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5',
  target: 'M12 2v5m0 10v5M2 12h5m10 0h5M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M12 11v2',
  lock: 'M5 12q0-2 2-2h10q2 0 2 2v7q0 2-2 2H7q-2 0-2-2zM8 10V7a4 4 0 0 1 8 0v3m-4 4v3',
  upload: 'M12 15V3m-5 5 5-5 5 5M4 14v4q0 2 2 2h12q2 0 2-2v-4',
  download:'M12 3v12m-5-5 5 5 5-5M4 15v3q0 2 2 2h12q2 0 2-2v-3',
  review: 'M3.2 10a9 9 0 1 1 .5 5M3 4v6h5.5M12 7v5l3 2',
  focus: 'M3 8V5a2 2 0 0 1 2-2h3m8 0h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3m8 0h3a2 2 0 0 0 2-2v-3M10 8l5.5 4-5.5 4z',
  book: 'M12 6Q7 2.7 2.5 5v14q5-2.3 9.5 1 4.5-3.3 9.5-1V5q-4.5-2.3-9.5 1v14',
  settings: 'M10 2.6h4l.65 2.3L17 6.25l2.34-.6 2 3.5-1.72 1.7v2.4l1.72 1.7-2 3.45-2.34-.6-2.35 1.3-.65 2.35h-4l-.65-2.35L7 17.8l-2.34.6-2-3.45 1.72-1.7v-2.4l-1.72-1.7 2-3.5 2.34.6L9.35 4.9zM12 8.6a3.4 3.4 0 1 0 0 6.8 3.4 3.4 0 0 0 0-6.8',
  file:'M4 5q0-2 2-2h8l6 6v10q0 2-2 2H6q-2 0-2-2zM14 3v6h6M8 13h8m-8 4h6',
  folder:'M2 7q0-2 2-2h5l2 2h9q2 0 2 2v9q0 2-2 2H4q-2 0-2-2zM2 10h20',
  trash:'M3 6h18M9 6V3h6v3m-10 0 1 14q0 1 2 1h8q2 0 2-1l1-14M10 10v7m4-7v7',
  cube:'m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5m-9 5v10',
  video:'M2 7q0-2 2-2h10q2 0 2 2v10q0 2-2 2H4q-2 0-2-2zM16 10l6-3.5v11L16 14',
  edit:'M3 21l1-5L16.6 3.4a1.6 1.6 0 0 1 2.3 0l1.7 1.7a1.6 1.6 0 0 1 0 2.3L8 20zM14 6l4 4',
  graph:'M3 3v18h18M7 15l4-5 4 3 6-8',
  loop:'M5 17a4 4 0 0 1-2-3v-4a4 4 0 0 1 4-4h11m-3-3 3 3-3 3M19 7a4 4 0 0 1 2 3v4a4 4 0 0 1-4 4H6m3 3-3-3 3-3',
  more:'M5 12a.7.7 0 1 1-1.4 0 .7.7 0 1 1 1.4 0M12.7 12a.7.7 0 1 1-1.4 0 .7.7 0 1 1 1.4 0M20.4 12a.7.7 0 1 1-1.4 0 .7.7 0 1 1 1.4 0',
};
export function Icon({name, size=20}: {name:keyof typeof strokes; size?:number}) {
  return <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" fill={name === 'play' || name === 'pause' ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d={strokes[name]} /></svg>;
}
