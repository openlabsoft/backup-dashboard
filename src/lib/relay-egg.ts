import path from "node:path";
import { ALREADY_TESTED, readDrills } from "./drill-log";
import { filesIn, wordOf } from "./file-kind";
import { LOCKED } from "./file-marks";
import { isPre } from "./pre";
import { mask } from "./log";
import { folderIn } from "./places";
import { inventory, type EggSource } from "./relay-read";
import { virtualId, type VirtualPart } from "./relay-virtual";
import type { Data } from "./store";

// place: the one the egg was pressed at, so that never another copy of the same backup is meant.
type Question = { fid?: string; card?: string; made?: string; index?: number; place?: string };
export function eggQuestion({ fid, card, made, index, place }: Record<string, unknown>): Question {
  if (fid !== undefined) {
    if (card !== undefined || made !== undefined || index !== undefined || place !== undefined || typeof fid !== "string" || !/^[\w-]{43}$/.test(fid)) throw Error();
    return { fid };
  }
  if (typeof card !== "string" || !/^[\w-]+$/.test(card) || typeof made !== "string" ||
      !Number.isFinite(Date.parse(made)) || new Date(made).toISOString() !== made ||
      index !== undefined && (typeof index !== "number" || !Number.isSafeInteger(index) || index < 0) ||
      place !== undefined && (typeof place !== "string" || !/^[\w-]{1,100}$/.test(place) || index !== undefined)) throw Error();
  return { card, made, ...(place === undefined ? { index: index ?? 0 } : { place }) };
}

// A saved Google folder can include account selectors, query keys and fragments.
// Rebuild only its ordinary folder page. Never forward a provider URL verbatim.
function location({ kind, dir, name }: EggSource) {
  if (!dir) return {};
  if (kind === "google") {
    const id = folderIn(dir);
    if (!id) return {};
    const link = "https://drive.google.com/drive/folders/" + id;
    return { address: link, link };
  }
  if (/[\r\n?#]|:\/\//.test(dir) || mask(dir) !== dir || mask(name) !== name) return {};
  const address = kind === "folder"
    ? (/^[a-z]:|^\\/i.test(dir) ? path.win32 : path.posix).join(dir, name)
    : dir.replace(/\/$/, "") + "/" + name;
  return { address };
}

// Resolve the selected file again on its owning PC. The wire object is an
// allow-list; inventory bindings, settings and the source log never leave it.
export async function eggDetails(d: Data, question: Record<string, unknown>, part?: VirtualPart) {
  const { card, made, fid, index, place } = eggQuestion(question);
  if (virtualId(card) && !part || part?.pc && card && !virtualId(card)) throw Error();
  const all: EggSource[] = [];
  await inventory(d, { page: 1, card }, part, undefined, f => { if (!card || f.id === card) all.push(f); });
  const matches = all.filter(f => fid ? f.fid === fid : f.id === card && f.at === made && (place === undefined || !f.permanent && f.from === place));
  const selected = matches[index ?? 0];
  if (!selected || fid && matches.length !== 1 || selected.virtual !== virtualId(selected.id)) throw Error();
  const { id, at } = selected;
  const own = all.filter(f => f.id === id && f.virtual === selected.virtual);
  const group = at ? own.filter(f => f.at === at) : [selected];
  if (new Set(group.map(f => f.fid)).size !== group.length) throw Error();
  const dates = [...new Set(own.flatMap(f => f.at ? [f.at] : []))].sort().reverse();
  const latest = own.filter(f => !f.permanent && f.at && !isPre(f.name)).map(f => f.at!).sort().at(-1);
  const tests = selected.virtual ? [] : await readDrills().catch(() => []);
  const tested = selected.virtual ? part?.jobs.find(j => j.id === id)?.drilled : undefined;
  const places = group.map(file => {
    if (!file.name || /[\\/\0\r\n]/.test(file.name) || file.name === "." || file.name === "..") throw Error();
    const drill = tested?.file === file.name && !file.permanent ? tested.result :
      tests.find(t => t.job === id && t.place === file.from && t.file === file.name && t.result !== "stopped" && t.message !== ALREADY_TESTED)?.result;
    const no = file.sync ? "동기화 백업은 삭제 불가" : !file.permanent && at && at === latest ? "마지막 성공 백업은 삭제 불가" : file.lock ? LOCKED : undefined; // a locked one can be moved and copied all the same
    return { fid: file.fid, kind: file.kind, title: file.title, name: mask(file.name), permanent: file.permanent,
      shape: file.form.shape, parts: file.form.parts, word: wordOf(file.form), ...location(file), account: file.account, bucket: file.bucket, drill, no, note: file.note, lock: file.lock };
  });
  const durationMs = group.find(f => f.durationMs && f.durationMs > 0)?.durationMs;
  return { card: id, at, nth: at ? dates.indexOf(at) + 1 : undefined, kind: wordOf(selected.form),
    name: filesIn(mask(selected.name), selected.form), size: selected.bytes ?? undefined, durationMs, fid: selected.fid, places };
}
