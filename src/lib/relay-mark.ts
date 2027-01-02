import { as } from "./actor";
import { markFile } from "./mark-file";
import { NOTE_MOST, VIRTUAL } from "./mark-words";
import { through } from "./pcs";
import { offline, target, Unavailable, upgrade } from "./relay-pcs";
import { type EggSource, inventory } from "./relay-read";
import { virtualId } from "./relay-virtual";
import type { Data } from "./store";
import type { Look } from "./types";

// A note or a lock put on a backup file from the phone: { act: "mark", pc, fid, note?, lock? }. What is not given stays; an empty note takes it away.
type Answer = ({ state: "ok" } & Look) | { state: "refused"; why: string };
type Body = Record<string, unknown>;
const GONE = "백업 파일 또는 저장소 변경";
const KNOWN = [GONE, VIRTUAL, `메모는 ${NOTE_MOST}자까지`, "동기화 백업은 메모와 잠금 불가", "없는 백업 파일"];
const refused = (e: unknown): Answer => { const { message } = e as Error; return { state: "refused", why: e instanceof Unavailable || KNOWN.includes(message) ? message : "처리 실패" }; };

// On the PC where the file lies: it alone can tell which one is meant.
export async function markByFid(d: Data, { fid, note, lock }: Body): Promise<Answer> {
  try {
    const found: EggSource[] = [];
    if (typeof fid === "string" && /^[\w-]{43}$/.test(fid)) await inventory(d, { page: 1, by: "file" }, undefined, undefined, (f) => { if (f.fid === fid) found.push(f); });
    if (found.length !== 1) throw new Error(GONE);
    const { id, from: place, name } = found[0];
    return { state: "ok", ...await markFile({ id, place, name, note, lock }) };
  } catch (e) { return refused(e); }
}
export async function markFor(d: Data, { pc, fid, note, lock }: Body, owner: string, name: string): Promise<Answer> {
  try {
    if (virtualId(pc)) throw new Error(VIRTUAL);
    const peer = target(d, pc);
    if (!peer) return await as(name, () => markByFid(d, { fid, note, lock }));
    const reply = await as(name, () => through(peer, "edit", "POST", "/api/jobs/phone-files", { owner, body: { act: "mark", fid, note, lock } }, "phone")).catch(() => { throw new Unavailable(offline); });
    if (reply.status !== 200) throw new Unavailable(upgrade); // an older one takes it for a deletion, and refuses
    return reply.body as Answer;
  } catch (e) { return refused(e); }
}
