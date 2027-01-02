import { cloudName } from "@/lib/steps";
import type { Drive } from "@/lib/types";
import { me } from "./me";

// Where a button leads that shows a folder: the page of its cloud, or the program for files of the PC in front of one.
const FILES = { windows: "윈도우 탐색기로 열기", mac: "Finder로 열기", linux: "파일 관리자로 열기" };
export const opensIn = (drive?: Pick<Drive, "s3">) => (drive ? `${cloudName(drive)} 열기` : FILES[me.system]);

// Behind the word on what opens a page in a new window.
export const Out = () => (
  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" role="img" aria-label="새 창" style={{ flex: "none" }}>
    <path d="M7 17 17.500 6.500M8.500 6.500h9v9" />
  </svg>
);
