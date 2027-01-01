import type { ExploreAsk, ExploreEntry, ExplorePage } from "@/lib/explore-types";
import { packNo } from "@/lib/explore-path";
import { isDatabase } from "@/lib/held";
import { ask } from "../ask";
import { may } from "../me";

// Which backups can be compared, and with which others.
const DUMP = "데이터베이스 백업은 통째로 한 파일이라 비교 불가";
export const ALONE = "비교할 다른 백업 없음";
// Why this one cannot be compared; empty when it can.
export const whyCompare = ({ name, folder, file }: ExploreEntry) => (!may("view") ? "권한 없음" : folder ? "백업 파일만 비교 가능" : file && isDatabase(file.card.type) ? DUMP : file?.shape === "folder" ? "" : packNo(name) ?? "zip 파일이 아님");
export const stampOf = (one: ExploreEntry) => one.file?.at ?? one.at ?? "", older = (a: ExploreEntry, b: ExploreEntry) => Date.parse(stampOf(a) || "0") - Date.parse(stampOf(b) || "0");
export const isMate = (one: ExploreEntry, of: ExploreEntry) => !!one.file && !!of.file && one.file.card.id === of.file.card.id && one.file.copy === of.file.copy && one.file.place === of.file.place && (one.file.guest ?? "") === (of.file.guest ?? "");

// The other backups of the same card in the same store, the newest first.
const PAGES = 5;
export async function matesOf(pc: string, path: string, of: ExploreEntry) {
  const all: ExploreEntry[] = [];
  for (let after: string | undefined, i = 0; i < PAGES; i++) {
    const page = await ask<ExplorePage>("/api/explore/list", "POST", { path, eggs: true, after } satisfies ExploreAsk, pc);
    all.push(...page.entries.filter((one) => isMate(one, of) && !whyCompare(one)));
    if (!(after = page.next)) break;
  }
  return all;
}
