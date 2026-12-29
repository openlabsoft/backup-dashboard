import type { JobType } from "@/lib/types";

const PATHS: Record<JobType, React.ReactNode> = {
  folder: <path d="M3 7a2 2 0 0 1 2-2h4l2.2 2.5H19a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />,
  perforce: <><path d="m12 3.5 8.5 4.3L12 12 3.5 7.8z" /><path d="m3.5 12 8.5 4.2 8.5-4.2" /><path d="m3.5 16.2 8.5 4.3 8.5-4.3" /></>,
  svn: <><path d="M4 8c2.2 0 2.2-2.5 4.4-2.5S10.6 8 12.8 8 15 5.5 17.2 5.5 18.5 7 20 7.6" /><path d="M4 13c2.2 0 2.2-2.5 4.4-2.5s2.2 2.5 4.4 2.5 2.2-2.5 4.4-2.5 1.3 1.5 2.8 2.1" /><path d="M4 18c2.2 0 2.2-2.5 4.4-2.5s2.2 2.5 4.4 2.5 2.2-2.5 4.4-2.5 1.3 1.5 2.8 2.1" /></>,
  forgejo: <><path d="M4 7h16v3c-3 0-5 1.5-5 4h-5c0-3-2.5-4-6-4z" /><path d="M10.5 14v3M14.5 14v3M7.5 19.5h10v-2.5h-10z" /></>,
  gitlab: <><rect x="4" y="4.5" width="16" height="6" rx="1.5" /><rect x="4" y="13.5" width="16" height="6" rx="1.5" /><path d="M7.5 7.5h.01M7.5 16.5h.01M11 7.5h5.5M11 16.5h5.5" /></>,
  gitea: <><circle cx="6.5" cy="5.5" r="2.2" /><circle cx="6.5" cy="18.5" r="2.2" /><circle cx="17.5" cy="8.5" r="2.2" /><path d="M6.5 7.7v8.6M17.5 10.7c0 3.6-11 1.6-11 5.6" /></>,
};

export default function Icon({ type }: { type: JobType }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[type]}
    </svg>
  );
}

const SIGNS = {
  run: <path d="M7 4.8v14.4L19 12z" fill="currentColor" />,
  try: <><path d="M9.5 3.5h5M10.5 3.5v6L5 18.2a1.6 1.6 0 0 0 1.4 2.3h11.2a1.6 1.6 0 0 0 1.4-2.3L13.5 9.5v-6" /><path d="M8 14.5h8" /></>,
  steps: <><rect x="3" y="4" width="7" height="6" rx="1.5" /><rect x="14" y="14" width="7" height="6" rx="1.5" /><path d="M10 7h4.5a3 3 0 0 1 3 3v4M15 11.8l2.5 2.5 2.5-2.5" /></>,
  open: <><path d="M20 12.5V9.4a2 2 0 0 0-2-2h-6.8L9 5H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h7" /><path d="M15 19.5l6-6M16.5 13.5H21V18" /></>,
  folder: <path d="M3 7a2 2 0 0 1 2-2h4l2.2 2.5H19a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />,
  settings: <><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></>,
  log: <><path d="M6 3.5h8.5L19 8v11a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 19V5A1.5 1.5 0 0 1 6 3.5z" /><path d="M8.5 10h4M8.5 13.5h7M8.5 17h7" /></>,
  restore: <><path d="M4 5v5h5" /><path d="M4.6 10A8 8 0 1 1 4 13.5" /><path d="M12 8.5V13l3 1.8" /></>,
  remove: <path d="M4 6.5h16M9.5 6.5V4h5v2.5M6 6.5l1 13.5h10l1-13.5M10 10.5v5.5M14 10.5v5.5" />,
  lines: <path d="M4 7h16M4 12h16M4 17h16" />,
  cards: <><rect x="4" y="4" width="16" height="7" rx="1.5" /><rect x="4" y="13.5" width="16" height="7" rx="1.5" /></>,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  up: <path d="M12 19.5V5M5.5 11.5 12 5l6.5 6.5" />,
  down: <path d="m6 9 6 6 6-6" />,
  search: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5 21 21" /></>,
  power: <><path d="M12 3.5v8" /><path d="M7 6.6a7.5 7.5 0 1 0 10 0" /></>,
  bell: <><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.6 1.8H4.4z" /><path d="M10 21a2.2 2.2 0 0 0 4 0" /></>,
  link: <><path d="M10 14a4.2 4.2 0 0 0 6 0l3.2-3.2a4.2 4.2 0 0 0-6-6L12 6" /><path d="M14 10a4.2 4.2 0 0 0-6 0l-3.2 3.2a4.2 4.2 0 0 0 6 6L12 18" /></>,
  copy: <><rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2" /><path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5" /></>,
  pc: <><rect x="3" y="4.5" width="18" height="12" rx="2" /><path d="M8.5 20h7M12 16.5V20" /></>,
  add: <path d="M12 5v14M5 12h14" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  help: <><path d="M9 9a3 3 0 1 1 4.6 2.5c-1 .7-1.6 1.2-1.6 2.5" /><path d="M12 17.8v.1" /><circle cx="12" cy="12" r="9.3" /></>,
  queue: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.2V12l3.2 2" /></>,
  tell: <><path d="M5 4.5h14a2 2 0 0 1 2 2v8.5a2 2 0 0 1-2 2h-7l-4.5 3.8V17H5a2 2 0 0 1-2-2V6.5a2 2 0 0 1 2-2z" /><path d="M12 7.8v3.6M12 14v.1" /></>,
  stop: <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" />,
};

// The small picture in front of the word on a button.
export function Sign({ of }: { of: keyof typeof SIGNS }) {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {SIGNS[of]}
    </svg>
  );
}
