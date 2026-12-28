import { Link } from 'react-router-dom';

export function Brand({ to = '/' }: { to?: string; compact?: boolean }) {
  return <Link to={to} className="brand" aria-label="VANGLE 球解 首页">
    <svg width="36" height="36" viewBox="0 0 40 40" aria-hidden="true" fill="currentColor">
      {[0,120,240].map(a=><g key={a} transform={'rotate('+a+' 20 20)'}>
        <path d="M20.8 18.5Q17 9.6 9.9 4.2A18.75 18.75 0 0 1 19.7 1.25Q26.1 6.7 27.6 16.2Q24.2 16.6 20.8 18.5Z"/>
        <path d="M23 1.5A18.75 18.75 0 0 1 38.6 17.8Q34.5 16 29.7 16Q28.2 7.7 23 1.5Z"/>
      </g>)}
    </svg>
    <span>VANGLE</span>
  </Link>;
}
