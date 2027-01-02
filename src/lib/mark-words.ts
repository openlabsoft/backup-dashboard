import type { Look } from "./types";

// What is said of a note and a lock on a backup file, see file-marks.ts. For the page too.
export const NOTE_MOST = 60; // letters
export const LOCKED = "잠긴 백업 파일은 삭제 불가. 잠금을 풀면 가능";
export const KEEPS = "잠긴 백업 파일은 덮어쓰기 불가. 잠금을 풀면 가능";
export const VIRTUAL = "개발 모드의 가상 파일은 메모와 잠금 불가";
export const ALONE = "다른 PC가 보낸 파일은 하나씩만 삭제 가능";
// Why a file cannot be deleted. A locked one can be moved and copied all the same.
export const whyKept = ({ no, lock }: { no?: string } & Look) => no || (lock ? LOCKED : undefined);
