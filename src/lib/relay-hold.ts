import { as } from "./actor";
import { confirmUsual } from "./odd";
import { stateOf, through } from "./pcs";
import { offline, target, Unavailable, upgrade } from "./relay-pcs";
import { virtualId } from "./relay-virtual";
import type { Data } from "./store";

// The phone says that a card whose last backup was much smaller than usual is all right, see odd.ts.
// at: of the hold that was seen on the phone. Another one that came since then is not confirmed with it.
export async function confirmFor(d: Data, { pc, card, held }: Record<string, unknown>, name: string): Promise<{ state: "ok" } | { state: "refused"; why: string }> {
  try {
    if (typeof card !== "string" || !/^[\w-]{1,100}$/.test(card) || typeof held !== "string" || virtualId(card) || virtualId(pc)) throw new Unavailable("없는 백업");
    const peer = target(d, pc);
    if (!peer) await as(name, () => confirmUsual(card, held));
    else {
      if (!stateOf(peer)?.jobs?.some((j) => j.id === card)) throw new Unavailable("없는 백업");
      const reply = await as(name, () => through(peer, "edit", "POST", `/api/jobs/${card}/usual`, { at: held })).catch(() => { throw new Unavailable(offline); });
      if (reply.status === 404) throw new Unavailable(upgrade);
      if (reply.status !== 200) throw new Error((reply.body as { error?: string } | undefined)?.error);
    }
    return { state: "ok" };
  } catch (e) {
    const { message } = e as Error;
    return { state: "refused", why: e instanceof Unavailable || KNOWN.includes(message) ? message : "처리 실패" };
  }
}
const KNOWN = ["이미 확인됨", "없는 백업", "권한 없음"];
