import { as } from "./actor";
import { leave } from "./pc-link";
import { forget } from "./pcs";
import { publicId, Unavailable } from "./relay-pcs";
import { virtualId } from "./relay-virtual";
import { mask } from "./log";
import { read } from "./store";

// From the phone: the connection with another PC is cut, as on the page. Its cards and its backup files stay there as they are.
export const UNLINK_OFF = "폰에서 PC 연결 끊기 꺼짐";
const NONE = "없는 PC", FAILED = "처리 실패";
type Answer = { state: "ok" } | { state: "refused"; why: string };

// side: "worker" is one that this PC looks after, "boss" one that looks after this PC. Each is called what the state calls it: what a boss is called can be what this PC is called too.
export async function unlinkFor({ act, pc, side }: Record<string, unknown>, by: string): Promise<Answer> {
  try {
    const d = await read();
    if (d.notify?.phone?.unlink !== true) throw new Unavailable(UNLINK_OFF);
    if (act !== "cut" || typeof pc !== "string" || !pc || side !== "worker" && side !== "boss") throw new Unavailable(FAILED);
    if (virtualId(pc)) throw new Unavailable("가상 PC는 연결을 끊을 수 없음");
    if (side === "worker") {
      if (pc === d.relay?.pc) throw new Unavailable("이 PC는 연결을 끊을 수 없음");
      const its = d.pcs?.list.filter((one) => publicId(one) === pc) ?? [];
      if (its.length !== 1) throw new Unavailable(NONE);
      await as(by, () => forget(its[0].id));
    } else {
      if (!d.bosses?.some(({ id }) => id === pc)) throw new Unavailable(NONE);
      await as(by, () => leave(pc));
    }
    return { state: "ok" };
  } catch (e) {
    return { state: "refused", why: e instanceof Error && e.message && !("code" in e) ? mask(e.message) : FAILED };
  }
}
