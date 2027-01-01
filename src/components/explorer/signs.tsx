// The small pictures that only the explorer needs, drawn like those in Icon.tsx.
const SIGNS = {
  star: <><path d="m12 3.800 2.500 5.200 5.700.8-4.100 4 1 5.700-5.100-2.700-5.100 2.700 1-5.700-4.100-4 5.700-.8z" /></>,
  cloud: <><path d="M7 19a4.700 4.700 0 0 1-.6-9.400 6 6 0 0 1 11.600-.3A4.900 4.900 0 0 1 17.500 19z" /></>,
  stores: <><rect x="3.500" y="4.500" width="17" height="5" rx="1.300" /><path d="M5 9.500V18a1.500 1.500 0 0 0 1.500 1.500h11A1.500 1.500 0 0 0 19 18V9.500M10 13.500h4" /></>,
  home: <><path d="M4 11.500 12 4.500l8 7" /><path d="M6 10v9.500h12V10M10 19.500v-5.500h4v5.500" /></>,
  pin: <><path d="M9 4h6l-1 6 3.500 3.500h-11L10 10zM12 13.500V20.500" /></>,
  cut: <><circle cx="6.500" cy="18" r="2.600" /><circle cx="17.500" cy="18" r="2.600" /><path d="M8 15.800 16.500 3.500M16 15.800 7.500 3.500" /></>,
  paste: <><path d="M8.500 5H6.500A1.500 1.500 0 0 0 5 6.500V19a1.500 1.500 0 0 0 1.500 1.500h11A1.500 1.500 0 0 0 19 19V6.500A1.500 1.500 0 0 0 17.500 5h-2" /><path d="M8.500 3.500h7V7h-7zM9 12h6M9 16h4" /></>,
  sort: <><path d="M8 19V5M4.500 8.500 8 5l3.500 3.500M16 5v14M12.500 15.500 16 19l3.500-3.500" /></>,
  dots: <><path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth="3.500" /></>,
  side: <><rect x="3" y="4.500" width="18" height="15" rx="2" /><path d="M14.500 4.500v15M17 9h1.500M17 12.500h1.500" /></>,
  back: <><path d="M19 12H5M11 5.500 4.500 12l6.500 6.500" /></>,
  fwd: <><path d="M5 12h14M13 5.500l6.500 6.500-6.500 6.500" /></>,
  right: <><path d="m9 6 6 6-6 6" /></>,
  pen: <><path d="M4 20l1-4.500L16 4.500l3.500 3.500L8.500 19zM13.500 7l3.500 3.500" /></>,
  newf: <><path d="M3 7a2 2 0 0 1 2-2h4l2.200 2.500H19a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><path d="M12 10.500v5M9.500 13h5" /></>,
  two: <><rect x="3.500" y="4.500" width="17" height="15" rx="2" /><path d="M12 4.500v15" /></>,
  trees: <><rect x="2.500" y="4.500" width="19" height="15" rx="2" /><path d="M12 4.500v15M5.500 8.500h3M5.500 12h3M5.500 15.500h3M15 8.500h3M15 12h3M15 15.500h3" /></>,
  huge: <><rect x="3.500" y="3.500" width="17" height="17" rx="2.500" /></>,
  big: <><rect x="3" y="6.500" width="7.500" height="11" rx="1.800" /><rect x="13.500" y="6.500" width="7.500" height="11" rx="1.800" /></>,
  mid: <><rect x="4" y="4" width="6.500" height="6.500" rx="1.500" /><rect x="13.500" y="4" width="6.500" height="6.500" rx="1.500" /><rect x="4" y="13.500" width="6.500" height="6.500" rx="1.500" /><rect x="13.500" y="13.500" width="6.500" height="6.500" rx="1.500" /></>,
  small: <><path d="M5 6h.01M12 6h.01M19 6h.01M5 12h.01M12 12h.01M19 12h.01M5 18h.01M12 18h.01M19 18h.01" strokeWidth="3.500" /></>,
  brief: <><path d="M4 6h6M4 12h6M4 18h6M14 6h6M14 12h6M14 18h6" /></>,
  list: <><path d="M4 6h16M4 12h16M4 18h16" /></>,
  tiles: <><rect x="3.500" y="4.500" width="6" height="6" rx="1.500" /><path d="M13 6h7.500M13 9.500h4.500" /><rect x="3.500" y="13.500" width="6" height="6" rx="1.500" /><path d="M13 15h7.500M13 18.500h4.500" /></>,
  content: <><rect x="3.500" y="5" width="17" height="6" rx="1.500" /><rect x="3.500" y="14" width="17" height="6" rx="1.500" /></>,
  fetch: <><path d="M12 4v11M7.500 10.500 12 15l4.500-4.500M4.500 19.500h15" /></>,
  out: <><path d="M4 13.500V18a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4.500M12 15V4M7.500 8.500 12 4l4.500 4.500" /></>,
  browser: <><rect x="3" y="4.500" width="18" height="15" rx="2.500" /><path d="M3 9h18M6.300 6.800h.01M9 6.800h.01" /></>,
  undo: <><path d="M8.500 5 4 9.500 8.500 14" /><path d="M4.500 9.500H14a5.500 5.500 0 0 1 0 11h-3" /></>,
  redo: <><path d="M20 5v5h-5" /><path d="M19.400 10A8 8 0 1 0 20 13.500" /></>,
};
export type Mine = keyof typeof SIGNS;
export function Glyph({ of, size = 15 }: { of: Mine; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {SIGNS[of]}
    </svg>
  );
}

// A folder in two tones, so that it is told from the one that stands for a store.
export const Folder = ({ size }: { size: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
    <path d="M2.5 6.5A2 2 0 0 1 4.5 4.5h4.800l2.200 2.500h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2z" fill="var(--accent)" />
    <path d="M2.5 10.5h19V18a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2z" fill="color-mix(in srgb, var(--accent) 62%, #fff)" />
  </svg>
);

// A zip that is open: a folder with a zipper.
export const Zipped = ({ size }: { size: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
    <path d="M2.5 6.5A2 2 0 0 1 4.5 4.5h4.800l2.200 2.500h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2z" fill="var(--accent)" />
    <path d="M15 8v8" stroke="#fff" strokeWidth="3.200" strokeDasharray="1.700 1.500" /><rect x="13" y="14.800" width="4" height="3.400" rx="1" fill="#fff" />
  </svg>
);

// A disk, and a file that is no backup.
export const Disk = ({ size }: { size: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="1.800" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 14l2.900-8a2 2 0 0 1 1.900-1.300h8.400A2 2 0 0 1 18.100 6L21 14" /><rect x="3" y="13" width="18" height="6.500" rx="1.800" fill="color-mix(in srgb, var(--accent) 18%, transparent)" /><path d="M16.500 16.300h.1M7 16.300h4" strokeLinecap="round" />
  </svg>
);
export const Other = ({ size }: { size: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="var(--soft)" strokeWidth="1.700" strokeLinejoin="round" aria-hidden="true">
    <path d="M6 3.500h8.500L19 8v11a1.500 1.500 0 0 1-1.500 1.500H6A1.500 1.500 0 0 1 4.500 19V5A1.500 1.500 0 0 1 6 3.500zM14.500 3.500V8H19" />
  </svg>
);

// Before the one that is chosen of several, as the menus of Windows mark it.
export const Dot = () => <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="5" fill="currentColor" /></svg>;
