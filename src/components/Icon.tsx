import type { JobType } from "@/lib/types";

const PATHS: Record<JobType, React.ReactNode> = {
  folder: <path d="M3 7a2 2 0 0 1 2-2h4l2.2 2.5H19a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />,
  perforce: <><path d="m12 3.5 8.5 4.3L12 12 3.5 7.8z" /><path d="m3.5 12 8.5 4.2 8.5-4.2" /><path d="m3.5 16.2 8.5 4.3 8.5-4.3" /></>,
  svn: <><path d="M4 8c2.2 0 2.2-2.5 4.4-2.5S10.6 8 12.8 8 15 5.5 17.2 5.5 18.5 7 20 7.6" /><path d="M4 13c2.2 0 2.2-2.5 4.4-2.5s2.2 2.5 4.4 2.5 2.2-2.5 4.4-2.5 1.3 1.5 2.8 2.1" /><path d="M4 18c2.2 0 2.2-2.5 4.4-2.5s2.2 2.5 4.4 2.5 2.2-2.5 4.4-2.5 1.3 1.5 2.8 2.1" /></>,
  forgejo: <><path d="M4 7h16v3c-3 0-5 1.5-5 4h-5c0-3-2.5-4-6-4z" /><path d="M10.5 14v3M14.5 14v3M7.5 19.5h10v-2.5h-10z" /></>,
  gitlab: <><rect x="4" y="4.5" width="16" height="6" rx="1.5" /><rect x="4" y="13.5" width="16" height="6" rx="1.5" /><path d="M7.5 7.5h.01M7.5 16.5h.01M11 7.5h5.5M11 16.5h5.5" /></>,
  gitea: <><circle cx="6.5" cy="5.5" r="2.2" /><circle cx="6.5" cy="18.5" r="2.2" /><circle cx="17.5" cy="8.5" r="2.2" /><path d="M6.5 7.7v8.6M17.5 10.7c0 3.6-11 1.6-11 5.6" /></>,
  oracle: <rect x="3" y="7" width="18" height="10" rx="5" />,
  postgres: <><ellipse cx="12" cy="6" rx="7.5" ry="2.8" /><path d="M4.5 6v12c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8V6" /><path d="M9 12.5v5M9 12.5h2.6a1.6 1.6 0 0 1 0 3.2H9" /></>,
  mssql: <><rect x="3.5" y="4" width="17" height="16" rx="2" /><path d="M3.5 9.3h17M3.5 14.6h17M9.5 9.3V20" /></>,
  mongodb: <><path d="M12 3c4 4.4 5.2 7.4 5.2 10.2 0 3-2 5-5.2 6-3.2-1-5.2-3-5.2-6C6.800 10.400 8 7.400 12 3z" /><path d="M12 9v12.500" /></>,
  mysql: <><ellipse cx="12" cy="6" rx="7.5" ry="2.8" /><path d="M4.5 6v12c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8V6" /><path d="M4.500 12c0 1.500 3.400 2.800 7.500 2.800s7.500-1.300 7.500-2.800" /></>,
  mariadb: <><ellipse cx="12" cy="6" rx="7.5" ry="2.8" /><path d="M4.5 6v12c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8V6" /><path d="M8.500 17.500v-5l3.500 3 3.500-3v5" /></>,
  redis: <><path d="m12 3.500 8.500 3.700L12 11 3.500 7.200z" /><path d="M3.500 7.200v9.600L12 20.500l8.500-3.700V7.200M3.500 12l8.500 3.700 8.500-3.700" /></>,
  sqlite: <><path d="M6 3.500h8.500L19 8v11a1.500 1.500 0 0 1-1.500 1.500H6A1.500 1.500 0 0 1 4.500 19V5A1.500 1.500 0 0 1 6 3.500z" /><ellipse cx="11.700" cy="11" rx="3.700" ry="1.500" /><path d="M8 11v5c0 .8 1.700 1.500 3.700 1.500s3.700-.7 3.700-1.500v-5" /></>,
  elasticsearch: <><path d="M4 12h12.500M5.500 7A9 9 0 0 1 19.500 8.500M5.500 17a9 9 0 0 0 14-1.500" /><path d="M5.500 7h13M5.500 17h13" /></>,
  cassandra: <><path d="M2.500 12S6 6 12 6s9.500 6 9.500 6-3.500 6-9.500 6-9.500-6-9.500-6z" /><circle cx="12" cy="12" r="3" /></>,
  docker: <><path d="M2.500 12.500h17c0-1.500.6-2.500 2-3M2.500 12.500c0 4.500 3 7 7.500 7 5 0 8-2.500 9.500-7" /><path d="M5 9.500h3v3H5zM8 9.500h3v3H8zM11 9.500h3v3h-3zM8 6.500h3v3H8zM11 6.500h3v3h-3zM11 3.500h3v3h-3z" /></>,
  teamcity: <><rect x="3.5" y="3.5" width="17" height="17" rx="2.5" /><path d="M7 8h5.5M9.750 8v6M17 9.200a2.600 2.600 0 1 0 0 3.600M7 17.200h5" /></>,
  jenkins: <><circle cx="12" cy="8" r="4.500" /><path d="M4.500 20.500c.5-4.300 3.500-6.500 7.500-6.500s7 2.200 7.500 6.500M10 17l2 1.300 2-1.300" /></>,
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
  bin: <path d="M4 6.500h16M9.5 6.500V4h5v2.500M6 6.500l1 13.500h10l1-13.500M10 10.500v5.500M14 10.500v5.5" />,
  folder: <path d="M3 7a2 2 0 0 1 2-2h4l2.2 2.5H19a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />,
  settings: <><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></>,
  log: <><path d="M6 3.5h8.5L19 8v11a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 19V5A1.5 1.5 0 0 1 6 3.5z" /><path d="M8.5 10h4M8.5 13.5h7M8.5 17h7" /></>,
  restore: <><path d="M4 5v5h5" /><path d="M4.6 10A8 8 0 1 1 4 13.5" /><path d="M12 8.5V13l3 1.8" /></>,
  remove: <path d="M4 6.5h16M9.5 6.5V4h5v2.5M6 6.5l1 13.5h10l1-13.5M10 10.5v5.5M14 10.5v5.5" />,
  unlock: <><rect x="5" y="10.5" width="14" height="10" rx="2" /><path d="M8 10.5V7.300a4 4 0 0 1 7.700-1.500M12 14.5v2.2" /></>,
  note: <><path d="M6 4h12a2 2 0 0 1 2 2v8l-6 6H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" /><path d="M20 14h-4a2 2 0 0 0-2 2v4M8 9h8M8 12.500h4.500" /></>,
  lines: <path d="M4 7h16M4 12h16M4 17h16" />,
  cards: <><rect x="4" y="4" width="16" height="7" rx="1.5" /><rect x="4" y="13.5" width="16" height="7" rx="1.5" /></>,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  up: <path d="M12 19.5V5M5.5 11.5 12 5l6.5 6.5" />,
  down: <path d="m6 9 6 6 6-6" />,
  undo: <><path d="M9 7 4 12l5 5" /><path d="M4 12h10.5a5.5 5.5 0 0 1 5.5 5.5V19" /></>,
  search: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5 21 21" /></>,
  power: <><path d="M12 3.5v8" /><path d="M7 6.6a7.5 7.5 0 1 0 10 0" /></>,
  bell: <><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.6 1.8H4.4z" /><path d="M10 21a2.2 2.2 0 0 0 4 0" /></>,
  lock: <><rect x="5" y="10.5" width="14" height="10" rx="2" /><path d="M8 10.5V7.8a4 4 0 0 1 8 0v2.7M12 14.5v2.2" /></>,
  swap: <path d="M4 8h14M14.5 4.5 18 8l-3.5 3.500M20 16H6M9.500 12.500 6 16l3.500 3.500" />,
  link: <><path d="M10 14a4.2 4.2 0 0 0 6 0l3.2-3.2a4.2 4.2 0 0 0-6-6L12 6" /><path d="M14 10a4.2 4.2 0 0 0-6 0l-3.2 3.2a4.2 4.2 0 0 0 6 6L12 18" /></>,
  copy: <><rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2" /><path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5" /></>,
  cloud: <path d="M7 18.5a4.3 4.3 0 0 1-.5-8.6 5.6 5.6 0 0 1 10.8-1.2 4.9 4.9 0 0 1-.3 9.8z" />,
  globe: <><circle cx="12" cy="12" r="8.7" /><path d="M3.4 12h17.2M12 3.3c2.5 2.5 3.7 5.4 3.7 8.7s-1.2 6.2-3.7 8.7c-2.5-2.5-3.7-5.4-3.7-8.7S9.5 5.8 12 3.3z" /></>,
  wifi: <><path d="M3.5 9.6a12.4 12.4 0 0 1 17 0" /><path d="M6.6 13a7.9 7.9 0 0 1 10.8 0" /><path d="M9.6 16.3a3.5 3.5 0 0 1 4.8 0" /><path d="M12 19.3h.01" /></>,
  phone: <><rect x="7" y="3" width="10" height="18" rx="2.2" /><path d="M10.8 18h2.4" /></>,
  pc: <><rect x="3" y="4.5" width="18" height="12" rx="2" /><path d="M8.5 20h7M12 16.5V20" /></>,
  bring: <><path d="M12 3.5V14M7.5 9.7 12 14.2l4.5-4.5" /><path d="M4 14.5V18a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3.5" /></>,
  add: <path d="M12 5v14M5 12h14" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  help: <><path d="M9 9a3 3 0 1 1 4.6 2.5c-1 .7-1.6 1.2-1.6 2.5" /><path d="M12 17.8v.1" /><circle cx="12" cy="12" r="9.3" /></>,
  queue: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.2V12l3.2 2" /></>,
  tell: <><path d="M5 4.5h14a2 2 0 0 1 2 2v8.5a2 2 0 0 1-2 2h-7l-4.5 3.8V17H5a2 2 0 0 1-2-2V6.5a2 2 0 0 1 2-2z" /><path d="M12 7.8v3.6M12 14v.1" /></>,
  stop: <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" />,
  egg: <><path d="M12 3.2c4.3 0 6.8 5.8 6.8 10A6.7 6.9 0 0 1 5.2 13.2c0-4.2 2.5-10 6.8-10z" /><path d="M8.6 11.5c.3-1.8 1-3.2 2-4.2" /></>,
  month: <><rect x="3.5" y="5" width="17" height="15.5" rx="2" /><path d="M3.5 10h17M8 3v4M16 3v4M8 14.5h3" /></>,
  disk: <><path d="M3 14l2.9-8a2 2 0 0 1 1.9-1.3h8.4A2 2 0 0 1 18.1 6L21 14" /><rect x="3" y="13" width="18" height="6.5" rx="1.8" /><path d="M16.5 16.3h.1M7 16.3h4" /></>,
  report: <><path d="M8.5 5H6.5A1.5 1.5 0 0 0 5 6.5V19a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19V6.5A1.5 1.5 0 0 0 17.5 5h-2" /><path d="M8.5 3.5h7V7h-7zM8.5 13.5l2.5 2.5 4.5-4.8" /></>,
  stats: <path d="M3.5 20.5h17M6.5 16.5v-4M12 16.5V5M17.5 16.5v-8" />,
};

// The small picture in front of the word on a button.
export function Sign({ of }: { of: keyof typeof SIGNS }) {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {SIGNS[of]}
    </svg>
  );
}
