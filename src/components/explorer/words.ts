import { zipOf } from "@/lib/explore-path";
import type { ExploreCloud, ExploreEntry, ExploreStore } from "@/lib/explore-types";
import { cloudName } from "@/lib/steps";
import type { Drive } from "@/lib/types";
import { bytes } from "../format";
import { isOwn } from "./own";

// What the page says of things, in one place, so that the tree, the list and the details say the same.
export const driveOf = (cloud: ExploreCloud): Pick<Drive, "s3"> => (cloud.kind === "google" ? {} : { s3: { kind: cloud.kind } as Drive["s3"] });
export const cloudWord = (cloud: ExploreCloud) => cloudName(driveOf(cloud) as Drive);
export const storeTitle = (store: Pick<ExploreStore, "cloud" | "at" | "name">) => (store.cloud ? cloudWord(store.cloud) : store.at || store.name);
export const kindWord = (one: ExploreEntry) => (!one.file ? (one.folder ? "폴더" : isOwn(one.path) || zipOf(one.path) ? "일반 파일" : "백업 파일 아님") : { whole: "한 파일", split: "나눈 파일", folder: "폴더 백업" }[one.file.shape]);
export const insideWord = (inside: ExploreEntry["inside"]) => (!inside ? "" : inside === "looks" ? "확인 중" : !inside.backups && !inside.others ? "비어 있음" : inside.others ? `백업 파일 ${inside.backups}개, 기타 ${inside.others}개` : `백업 파일 ${inside.backups}개`);
export const drillWord = { ok: "복원 테스트 성공", failed: "복원 테스트 실패", skipped: "" };
export const sizeWord = (n: number | null) => (n === null ? "" : bytes(n));
export const sumOf = (all: ExploreEntry[]) => all.reduce((n, one) => n + (one.bytes ?? 0), 0);
// 폴더 2개, 파일 5개
export function countWord(all: ExploreEntry[]) {
  const folders = all.filter((one) => one.folder).length, files = all.length - folders;
  return folders && files ? `폴더 ${folders}개, 파일 ${files}개` : folders ? `폴더 ${folders}개` : `파일 ${files}개`;
}
