import os from "node:os";
import { addresses } from "./login";
import type { DockOff, DockSettings, DockSetup } from "./drill-kinds";
import { badName, DOCK_OFF, DOCK_START, NEWEST } from "./drill-kinds";
import { isHome } from "./phone-way";
import { addAct, read, update } from "./store";

// How the containers that tests left are switched on, on the PC with that Docker: each card for itself. Cards are known by a mark of theirs, see cardMark in drill-box.ts.
// What lies beside cards is from an earlier version, where all but the port was the same for all of them: each card begins with it, and nothing is written there any more. Only the time to go off is not taken over: a card goes off by itself when that was chosen for it.
type Own = DockSetup;
export type Kept = Omit<Own, "port" | "name" | "version"> & { ports?: Record<string, number>; cards?: Record<string, Own>; free?: Record<string, number>; images?: Record<string, { image: string; at: string }> }; // images: what was downloaded for each card and is left for its next test. // free: the port that each card takes by itself, which is told before it is used
export const dockSettings = async (): Promise<Kept> => (await read()).docking ?? {};
export const ownOf = ({ open, memory, cpus, ports, cards }: Kept, card: string): Own => ({ open, memory, cpus, port: ports?.[card], ...cards?.[card] });
// Others at home get in as long as nobody switched that off.
export const isOpen = ({ open }: Pick<Own, "open">) => open !== false;
// No more than there is. What was chosen stays written down, for the day there is more again.
const within = (wanted: number | undefined, start: number, most?: number) => Math.max(1, Math.min(wanted ?? start, most ?? Infinity));
export const viewOf = (kept: Kept, card: string, most?: DockSettings["most"]): DockSettings => {
  const { open, memory, cpus, off, port, name, version, image } = ownOf(kept, card);
  return { open: isOpen({ open }), memory: within(memory, DOCK_START.memory, most?.memory), cpus: within(cpus, DOCK_START.cpus, most?.cpus), off: off ?? 0, name: name ?? "", version: version ?? "", image: image !== false, ...(port && { port }), ...(most && { most }) };
};

const whole = (value: unknown, from: number, to: number) => { if (!Number.isInteger(value) || (value as number) < from || (value as number) > to) throw new Error("잘못된 설정"); return value as number; };
export function setupOf(body: Record<string, unknown>, most?: DockSettings["most"]): DockSetup {
  const { open, memory, cpus, off, port, name, version, image } = body;
  if (open !== undefined && typeof open !== "boolean") throw new Error("잘못된 설정");
  if (image !== undefined && typeof image !== "boolean") throw new Error("잘못된 설정");
  if (off !== undefined && !DOCK_OFF.includes(off as DockOff)) throw new Error("잘못된 설정");
  if (port !== undefined && port !== 0 && !(Number.isInteger(port) && (port as number) >= 1024 && (port as number) <= 65535)) throw new Error("포트는 1024에서 65535 사이");
  if (name !== undefined && (typeof name !== "string" || (name && badName(name)))) throw new Error((typeof name === "string" && badName(name)) || "잘못된 설정");
  if (version !== undefined && (typeof version !== "string" || (version !== NEWEST && !/^(\d[\w.-]{0,19})?$/.test(version)))) throw new Error("잘못된 설정");
  return {
    ...(open !== undefined && { open }), ...(off !== undefined && { off: off as DockOff }), ...(port !== undefined && { port: port as number }), ...(name !== undefined && { name }), ...(version !== undefined && { version }), ...(image !== undefined && { image }),
    ...(memory !== undefined && { memory: whole(memory, 1, most?.memory ?? 1024) }), ...(cpus !== undefined && { cpus: whole(cpus, 1, most?.cpus ?? 1024) }),
  };
}
export async function saveDocking(card: string, set: DockSetup) {
  await update((d) => {
    d.docking = { ...d.docking, cards: { ...d.docking?.cards, [card]: { ...d.docking?.cards?.[card], ...set } } };
    addAct(d, null, set.open === undefined ? "도커 설정 변경" : set.open ? "켜 둔 도커에 다른 PC에서도 접속 켜기" : "켜 둔 도커에 다른 PC에서도 접속 끄기", set.open === false ? "off" : "did", undefined, { kind: "drill" });
  });
}

// Ports that other cards have, or would take.
export const portsOfOthers = ({ ports, cards, free }: Kept, card: string): Set<number> => new Set([ports, free, Object.fromEntries(Object.entries(cards ?? {}).map(([mark, { port }]) => [mark, port ?? 0]))].flatMap((its) => Object.entries(its ?? {}).flatMap(([mark, port]) => (mark !== card && port ? [port] : []))));
export const noteFree = (card: string, port: number) => update((d) => { d.docking = { ...d.docking, free: { ...d.docking?.free, [card]: port } }; });

// The image a card left for its next test. None when nothing of it is to stay. One that no test used for a long time goes: its card may be gone.
const OLD = 90 * 86_400_000;
export const noteImage = (card: string, image?: string) => update((d) => {
  const images = { ...d.docking?.images };
  if (image) images[card] = { image, at: new Date().toISOString() }; else delete images[card];
  d.docking = { ...d.docking, images };
});
export const imagesOf = (kept: Kept, card?: string): string[] => Object.entries(kept.images ?? {}).flatMap(([mark, { image, at }]) => ((!card || mark === card) && ownOf(kept, mark).image !== false && Date.now() - Date.parse(at) < OLD ? [image] : []));

// ---- Who gets in ----

const plain = (ip = "") => ip.replace(/^::ffff:/, "");
const bits = (ip: string) => ip.split(".").reduce((n, one) => n * 256 + Number(one), 0);
type Net = { address: string; netmask: string; family: string };
// Only this PC, and devices with an address of a home that is in the same network as one of this PC. Whoever comes from the internet has another one.
export function mayCome(from: string | undefined, open: boolean, nets: Net[] = Object.values(os.networkInterfaces()).flatMap((list) => list ?? [])): boolean {
  const ip = plain(from);
  if (/^127\./.test(ip)) return true;
  if (!open || !isHome(ip)) return false;
  return nets.some(({ address, netmask, family }) => {
    if (family !== "IPv4" || !isHome(address)) return false;
    const size = 2 ** 32 - bits(netmask); // how many addresses that network has
    return Math.floor(bits(address) / size) === Math.floor(bits(ip) / size);
  });
}
// Where this PC is found at home. None without a network.
export const homeAddress = () => addresses().map((url) => new URL(url).hostname).find(isHome);
