import type { StepId } from "@/lib/types";
import type { RestoreStepId } from "@/lib/restore-types";

// The pictures of the steps of a backup and of a restore.
const FOLDER = "M3 7a2 2 0 0 1 2-2h4l2.2 2.500H19a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z";
const CLOUD = "M7 18.500a4 4 0 0 1-.5-8A5.5 5.5 0 0 1 17 9.500a4.5 4.5 0 0 1 .5 9z";
const PAGE = "M6 3.500h8.500L19 8v11a1.5 1.5 0 0 1-1.5 1.500H6A1.5 1.5 0 0 1 4.5 19V5A1.5 1.5 0 0 1 6 3.500z";
const PICTURES = {
  folder: <path d={FOLDER} />,
  differ: <path d="M4 8.500h15M15.5 5 19 8.5 15.5 12M20 15.500H5M8.5 12 5 15.5 8.5 19" />,
  copy: <><rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2" /><path d="M15.5 8.500V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.500a2 2 0 0 0 2 2h2.5" /></>,
  pack: <><path d={PAGE} /><path d="M10 3.500v2.700M10 9v2M10 13.700v3.3" /></>,
  open: <><path d="M4 11v7.500a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V11M4 11h16M4 11 2.5 7.500M20 11l1.5-3.5" /><path d="M12 8V2.500M9.3 5 12 2.3 14.7 5" /></>,
  flag: <path d="M6 21V4M6 4.500h11.500l-2.5 4 2.5 4H6" />,
  base: <><ellipse cx="12" cy="6" rx="7.5" ry="2.8" /><path d="M4.5 6v12c0 1.5 3.4 2.8 7.5 2.800s7.5-1.3 7.5-2.800V6M4.5 12c0 1.5 3.4 2.8 7.5 2.800s7.5-1.3 7.5-2.8" /></>,
  check: <><circle cx="10.5" cy="10.5" r="6.8" /><path d="m15.6 15.6 5 5M7.8 10.700l2 2 3.5-3.9" /></>,
  find: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5 21 21" /></>,
  down: <path d="M12 3.500V14M7.5 9.7 12 14.200l4.5-4.500M4 14.500V18a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3.5" />,
  off: <path d="M12 3.500v8M7 6.600a7.5 7.5 0 1 0 10 0" />,
  on: <path d="M7.5 5v14L19 12z" />,
  pulse: <path d="M3 12.500h4l2.5-7 4.5 13 2.5-6H21" />,
  disk: <><path d="M3 14l2.9-8a2 2 0 0 1 1.9-1.300h8.400A2 2 0 0 1 18.1 6L21 14" /><rect x="3" y="13" width="18" height="6.5" rx="1.8" /><path d="M16.5 16.300h.1M7 16.300h4" /></>,
  cloud: <path d={CLOUD} />,
  upload: <><path d={CLOUD} /><path d="M12 15.700v-5M9.7 12.700l2.3-2.3 2.3 2.3" /></>,
  key: <><circle cx="8" cy="15.5" r="4" /><path d="M11 12.5 19.5 4M15.5 8l2.8 2.8" /></>,
  lock: <><rect x="5" y="10.5" width="14" height="10" rx="2" /><path d="M8 10.500V7.800a4 4 0 0 1 8 0v2.700M12 14.500v2.2" /></>,
  bin: <path d="M4 6.500h16M9.5 6.500V4h5v2.500M6 6.500l1 13.500h10l1-13.500M10 10.500v5.500M14 10.500v5.5" />,
  size: <path d="M4.5 20V12M9.5 20V7M14.5 20v-5M19.5 20V4" />,
  box: <><path d="m12 3 8 4.300v9.400L12 21l-8-4.300V7.300z" /><path d="m4 7.3 8 4.4 8-4.400M12 11.700V21" /></>,
};
type Picture = keyof typeof PICTURES;
const BACKUP: Record<Exclude<StepId, `to${number}`>, Picture> = {
  look: "folder", latest: "down", same: "differ", diff: "differ", pre: "copy", off: "off", checkpoint: "flag", copy: "copy", zip: "pack", dump: "base", on: "on", answer: "pulse",
  verify: "check", put: "disk", fetch: "down", config: "key", compare: "check", lock: "lock", drive: "cloud", upload: "upload", finish: "check", gone: "bin", old: "bin", size: "size",
};
const RESTORE: Record<RestoreStepId, Picture> = { find: "find", dock: "box", fetch: "down", test: "open", load: "base", boot: "on", look: "pulse", make: "base", save: "copy", tried: "check", put: "folder" };

// How a step of a backup looks; away: what it works with is no folder of this PC.
export const signOf = (id: StepId, away = false): Picture => (id.startsWith("to") ? (away ? "upload" : "disk") : id === "look" && away ? "pulse" : BACKUP[id as keyof typeof BACKUP]);
export const restoreSign = (id: RestoreStepId): Picture => RESTORE[id];
export type { Picture };
export default function StepSign({ of }: { of: Picture }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{PICTURES[of]}</svg>;
}
