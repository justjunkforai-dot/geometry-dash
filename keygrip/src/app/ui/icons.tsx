import type { ReactNode } from 'react';

const P: Record<string, ReactNode> = {
  play: <path d="M6.5 4.2v11.6L16 10z" fill="currentColor" />, pause: <path d="M5.5 4.5h3v11h-3zM11.5 4.5h3v11h-3z" fill="currentColor" />,
  sound: <><path d="M3.5 7.8h2.8L10 4.6v10.8l-3.7-3.2H3.5z" /><path d="M12.7 7.6a3.4 3.4 0 0 1 0 4.8M14.9 5.4a6.5 6.5 0 0 1 0 9.2" /></>, mute: <><path d="M3.5 7.8h2.8L10 4.6v10.8l-3.7-3.2H3.5z" /><path d="m13 8 4 4M17 8l-4 4" /></>,
  undo: <path d="M7 4.5 3.5 8 7 11.5M4 8h7.5a4 4 0 0 1 0 8H8" />, redo: <path d="M13 4.5 16.5 8 13 11.5M16 8H8.5a4 4 0 0 0 0 8H12" />,
  plus: <path d="M10 4v12M4 10h12" />, close: <path d="m5 5 10 10M15 5 5 15" />, check: <path d="m4.5 10.5 3.5 3.5 7.5-8" />, minus: <path d="M4 10h12" />,
  trash: <path d="M4 6h12M8 6V4h4v2M5.5 6l.7 10h7.6l.7-10M8.5 9v4.5M11.5 9v4.5" />, copy: <path d="M7 7V4h9v9h-3M4 7h9v9H4z" />,
  film: <path d="M3.5 4.5h13v11h-13zM3.5 8h13M3.5 12h13M7 4.5V8M7 12v3.5M13 4.5V8M13 12v3.5" />, loop: <path d="M5 8.5V7a2 2 0 0 1 2-2h7.5M12.5 3l2 2-2 2M15 11.5V13a2 2 0 0 1-2 2H5.5M7.5 17l-2-2 2-2" />,
  target: <><circle cx="10" cy="10" r="5" /><path d="M10 2.5V6M10 14v3.5M2.5 10H6M14 10h3.5" /></>, save: <path d="M10 3.5v9M6.5 9.5 10 13l3.5-3.5M4 16.5h12" />, upload: <path d="M10 13V4M6.5 7 10 3.5 13.5 7M4 16.5h12" />,
  search: <><circle cx="9" cy="9" r="4.8" /><path d="m12.7 12.7 3.8 3.8" /></>, folder: <path d="M3 5.5h5l1.5 2H17v8H3z" />, picture: <path d="M3.5 4.5h13v11h-13zM3.5 13l3.7-3.7 3 3 2.3-2.3 4 4M13 7.3h.01" />,
  camera: <><path d="M3 6.5h9v7.5H3zM12 9l5-2.5V14l-5-2.5z" /></>, burst: <path d="M10 3v3.2M10 13.8V17M3 10h3.2M13.8 10H17M5 5l2.3 2.3M12.7 12.7 15 15M15 5l-2.3 2.3M7.3 12.7 5 15" />, look: <><circle cx="10" cy="10" r="6.5" /><path d="M10 3.5v13a6.5 6.5 0 0 0 0-13z" fill="currentColor" /></>,
  text: <path d="M4.5 6.5v-2h11v2M10 4.5v11M8 15.5h4" />, music: <><path d="M7.5 14V5l8-1.5v9" /><circle cx="5.7" cy="14" r="1.8" /><circle cx="13.7" cy="12.5" r="1.8" /></>, dial: <><path d="M4 6h6M14 6h2M4 14h2M10 14h6" /><circle cx="12" cy="6" r="1.8" /><circle cx="8" cy="14" r="1.8" /></>,
  mic: <path d="M10 3a2.3 2.3 0 0 1 2.3 2.3v4.4a2.3 2.3 0 0 1-4.6 0V5.3A2.3 2.3 0 0 1 10 3zM5 9.5a5 5 0 0 0 10 0M10 14.5V17M7.5 17h5" />,
  script: <path d="M5 3.5h10v13H5zM7.5 7h5M7.5 10h5M7.5 13h3" />,
  slate: <path d="M3.5 8.5h13v8h-13zM3.7 8.4l12-3.8-.9-2-11.6 3.6zM7 7.3l-.9-2.2M11 6l-.9-2.2" />, key: <><circle cx="6.5" cy="13.5" r="3" /><path d="m8.7 11.3 7-7M13 7l2.3 2.3" /></>, more: <path d="M5 10h.01M10 10h.01M15 10h.01" strokeWidth="2.6" />,
  left: <path d="m12 4.5-5.5 5.5 5.5 5.5" />, right: <path d="m8 4.5 5.5 5.5L8 15.5" />, down: <path d="m4.5 8 5.5 5.5L15.5 8" />, retry: <path d="M15.5 8A6 6 0 1 0 16 11.5M16 4v4h-4" />,
  cut: <path d="M10 4v12" />, dissolve: <path d="M4 16 16 4M4 4h12v12H4z" />, lock: <path d="M5 9h10v7H5zM7 9V6.5a3 3 0 0 1 6 0V9" />,
};
export function Icon({ name, size = 20 }: { name: keyof typeof P | string; size?: number }) {
  return <svg className="icon" width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{P[name]}</svg>;
}
export const Mark = ({ size = 22 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 22 22" aria-hidden="true"><path fill="#383d96" d="M0 0h10v10H0z" /><path fill="#e7c71f" d="M12 0h10v10H12z" /><path fill="#af363c" d="M0 12h10v10H0z" /><path fill="#f3f3f2" d="M12 12h10v10H12z" /></svg>
);
