import fs from "node:fs/promises";
import path from "node:path";
import { as } from "./actor";
import { warn } from "./log";
import { diskOf, diskThere, fold } from "./platform";
import { asides, here, lacking, makeSelf, spotsOf } from "./self-backup";
import type { SelfView } from "./self-types";
import { addAct, dataDir, read, update } from "./store";
import { folder } from "./validate";

// The same file once a day into a folder that was chosen, so that there is a new one when this PC breaks. Without the passwords: nobody is there to type the one that would lock them.
const EVERY = 24 * 60 * 60 * 1000, AGAIN = 60 * 60 * 1000, LOOK = 10 * 60 * 1000;
export const MOST = 10; // are kept
export type Keep = { on: boolean; dir: string; at?: string; tried?: string; fault?: string; names?: string[] }; // names: those that were made there, the newest first. Only these are ever deleted

let going: Promise<unknown> | undefined;
export function keepNow() {
  return going ??= (async () => {
    const keep = (await read()).self?.keep;
    if (!keep?.on) return;
    const tried = new Date().toISOString();
    try {
      if (!diskThere(keep.dir)) throw new Error("드라이브나 공유 폴더를 찾을 수 없음");
      const { name, made, bytes } = await makeSelf(), at = path.join(keep.dir, name);
      await fs.mkdir(keep.dir, { recursive: true });
      await fs.writeFile(`${at}.tmp`, bytes);
      await fs.rename(`${at}.tmp`, at);
      const names = [name, ...(keep.names ?? []).filter((n) => n !== name)];
      for (const old of names.splice(MOST)) await fs.rm(path.join(keep.dir, path.basename(old)), { force: true }).catch((e) => warn("an old backup of the settings was not deleted", (e as Error).message));
      await update((d) => { if (d.self?.keep?.dir === keep.dir) Object.assign(d.self.keep, { at: made, tried, names, fault: undefined }); });
    } catch (e) {
      const { code, message } = e as NodeJS.ErrnoException, fault = code ? `폴더에 저장할 수 없음 (${code})` : message;
      await update((d) => {
        const its = d.self?.keep;
        if (!its || its.dir !== keep.dir) return;
        if (its.fault !== fault) addAct(d, null, `대시보드 백업 실패 ${fault}`, "failed", "");
        Object.assign(its, { tried, fault });
      });
    }
  })().finally(() => { going = undefined; });
}

export function watchSelf() {
  const look = async () => {
    const keep = (await read()).self?.keep;
    if (keep?.on && Date.now() - (Date.parse(keep.tried ?? "") || 0) >= (keep.fault ? AGAIN : EVERY)) await as("", keepNow);
  };
  setInterval(() => void look().catch((e) => console.error("settings not backed up", e)), LOOK).unref();
  setTimeout(() => void look().catch((e) => console.error("settings not backed up", e)), 60_000).unref();
}

export async function setKeep(on: boolean, dir: unknown) {
  const at = on ? folder(dir, "저장할 폴더") : undefined;
  if (at && (fold(path.resolve(at)) + path.sep).startsWith(fold(path.resolve(dataDir)) + path.sep)) throw new Error("대시보드 데이터 폴더 안에는 저장 불가");
  await here();
  await update((d) => {
    const old = d.self!.keep;
    d.self!.keep = at && at !== old?.dir ? { on, dir: at } : { ...old, on, dir: at ?? old?.dir ?? "", tried: undefined, fault: undefined };
    if (!!old?.on !== on || (at && at !== old?.dir)) addAct(d, null, `대시보드 자동 백업 ${on ? `켜짐 ${at}` : "꺼짐"}`);
  });
  if (on) await keepNow();
}

export async function selfView(): Promise<SelfView> {
  const me = await here(), d = await read(), { keep, restored } = d.self!, dir = keep?.dir ?? "";
  const waiting = d.jobs.filter((j) => j.returned).map(({ id, name, type }) => ({ id, name, type })), lacks = restored ? lacking(d, d.notify, restored.lacks) : [];
  return {
    here: me, cards: d.jobs.length, stores: d.depots?.length ?? 0, secrets: spotsOf(d, d.notify).filter(({ box, keys }) => keys.some((key) => box[key])).length,
    keep: { on: !!keep?.on, dir, at: keep?.at, name: keep?.names?.[0], fault: keep?.fault, many: keep?.names?.length ?? 0, most: MOST, same: !!dir && fold(diskOf(path.resolve(dir))) === fold(diskOf(path.resolve(dataDir))) },
    before: await asides(),
    ...(restored && (waiting.length || lacks.length) && { restored: { at: restored.at, made: restored.made, from: restored.from, other: restored.from.id !== me.id && !restored.off, lacks, waiting } }),
  };
}
