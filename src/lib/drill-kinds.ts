import type { JobType } from "./types";

// How a backup is tried out: only unpacked, or put back into the program it came from, in a container that is thrown away afterwards.
export type DrillHow = "unzip" | "docker";
export type DrillWay = { how: DrillHow; pc?: string; keep?: boolean; folder?: boolean; on?: boolean }; // pc: whose Docker, by its id; none for the one where the backup is; keep: what it was put in stays when it went well, the folder or the container; folder: for a program in Docker, the folder that was unpacked on the way stays too; on: and its container stays switched on, never for a set test

// How one begins that somebody starts, as long as nothing else was chosen for it: what is in Docker stays, and a program stays on, so that one can go in and look. Set tests leave nothing unless the card says so.
export const startWay = (type: string, way?: DrillWay): DrillWay => (way?.how === "docker" ? { ...way, keep: true, ...(inDocker(type) && { on: true }) } : way ?? { how: "unzip" });

// The one list of what can be put back in Docker. A program that gets a recipe in drill-recipes.ts is added here, and everything else follows: the choice, and the label at the ways to restore.
export const IN_DOCKER = ["gitea", "perforce"] as const satisfies readonly JobType[];
export type InDocker = (typeof IN_DOCKER)[number];
export const inDocker = (type: string): type is InDocker => (IN_DOCKER as readonly string[]).includes(type);
export const programDrill = (job: { type: string; method?: string }) => inDocker(job.type) && job.method !== "sync";
// Every other kind is only unpacked there and looked at, so that no folder of the PC is used for it. It needs no program, just a small system.
export const PLAIN = "files", PLAIN_SYSTEM = "1.37";
export type Boxed = InDocker | typeof PLAIN;
export const boxFor = (type: string): Boxed => (inDocker(type) ? type : PLAIN);
export const isBoxed = (type: unknown): type is Boxed => type === PLAIN || (typeof type === "string" && inDocker(type));
export const dockerDrill = (job: { method?: string }) => job.method !== "sync";
export const onlyUnpacks = (type: string, how?: string) => how === "docker" && !inDocker(type);

// What is known of a Docker, and of what would have to be downloaded there. none: not installed; off: installed but not running; bad: anything else, see why; no: Docker is fine, but not with the version that was chosen.
export type DockLook = { state: "ok" | "none" | "off" | "bad"; why?: string; no?: string; version?: string; made?: string; pull?: number; room?: number; name?: string; engine?: string; image?: string; there?: boolean; used?: number; free?: number }; // free: what Docker can still take, none when that cannot be found out; engine: the version of Docker itself; image: what the container is made of; there: it is in Docker already; used: what Docker takes on the disk in all, only when it was asked for; room: about what it takes there, in bytes; name: of the PC; version: of the program that is put up; made: of the one that made the backup, when somebody chose another; pull: bytes, 0 when it is all there, none when it is not known
export const NO_DOCKER = "도커 설치 필요", DOCKER_OFF = "도커 꺼짐";
export const dockWhy = ({ state, why, no }: DockLook) => (state === "ok" ? no ?? "" : state === "none" ? NO_DOCKER : state === "off" ? DOCKER_OFF : why || "도커를 쓸 수 없음");
// The container of a test, which this program made. gone: whether it was taken away at the end; none as long as that is not known. stays: it was left there on purpose, switched off.
export type BoxKept = { name: string; id: string; image: string; gone?: boolean; stays?: true };
// What a test left on purpose: a folder on the PC of the card, or a container. Of each card only what the last one left, which can be one of each.
export type DrillKept = { id: string; at: string; how: DrillHow; file?: string; files?: number; size?: number; dir?: string; pc?: string; dock?: string; box?: BoxKept }; // id: of the test, and one of its own for a folder that stays beside a container; pc, dock: whose Docker it is in, by its id and its name
// A container that was left, as it is now. starts: it is being switched on; gone: it is not there any more. port: where its program answers; host: at which address of a home, when other PCs may come too, else on the PC with that Docker alone; blocked: the firewall of that PC keeps them out; ends: when it goes off by itself; accounts: who can sign in, where that is not everybody; why: what is wrong, or why it cannot be switched on.
export type BoxLive = { state: "on" | "off" | "starts" | "gone"; port?: number; host?: string; blocked?: true; ends?: string; accounts?: string[]; why?: string };
// How containers that stay are switched on, by the PC with that Docker. open: other PCs of the same home get in too; memory: in GB; off: hours until it goes off by itself, 0 for never; port: only for the one card, none when a free one is taken; name: of the container that the next test of that card leaves; version: of the program its tests are done with when somebody starts them, the set ones always take that of the backup. Both are "" when nobody chose, and not there from an older version. most: what that Docker has.
export const DOCK_START = { memory: 4, cpus: 2 }, DOCK_OFF = [0, 1, 3, 6, 12, 24, 72, 168] as const;
export type DockOff = (typeof DOCK_OFF)[number];
export type DockSetup = { open?: boolean; memory?: number; cpus?: number; off?: DockOff; port?: number; name?: string; version?: string; image?: boolean };
export type DockSettings = Required<Omit<DockSetup, "port" | "name" | "version">> & { port?: number; name?: string; version?: string; saved?: number; taken?: true; held?: true; auto?: string; now?: number; next?: number; host?: string; on?: true; blocked?: true; most?: { memory: number; cpus: number } }; // taken: something else is at that port just now; held: another container has that name; auto: what the next container is called when nobody chose; now: the port its container that is on has; next: the one it takes by itself when it is switched on; saved: how much the program takes that was left for the next test; host: of that PC at home; on, blocked: as in BoxLive, of its container
// As it is right now. cpu: percent, of one core; memory, most: what it takes and may take, in bytes; free: room in Docker as it began.
export type BoxSeen = Omit<BoxKept, "gone" | "stays"> & { state: string; began?: string; cpu?: number; memory?: number; most?: number; free?: number };
export type DockFacts = { repos?: number; users?: number; changes?: number; files?: number }; // what was there once it ran

// What a container may be called. Docker takes an id too where it wants a name, so what could be the beginning of one is none, and ours have a beginning of their own.
export const OUR_BOX = "backup-dashboard-", BOX_NAME = "영문이나 숫자로 시작해 영문, 숫자, 점, 밑줄, 하이픈으로 2~63자", BOX_OURS = `${OUR_BOX}로 시작하는 이름은 대시보드가 씀`, BOX_ID = "0~9와 a~f로만 된 이름은 도커의 ID와 구별되지 않음";
// What one is called by itself. n: as others have the ones before.
export const autoName = (n = 1) => `restore-test${n > 1 ? `_${n}` : ""}`;
export const badName = (name: string) => (!/^[A-Za-z0-9][A-Za-z0-9_.-]{1,62}$/.test(name) ? BOX_NAME : name.toLowerCase().startsWith(OUR_BOX) ? BOX_OURS : /^[0-9a-f]+$/i.test(name) ? BOX_ID : "");

export const NEWEST = "latest"; // in place of a version: the newest one there is as the test begins
// Versions of the programs: 1.22.3, 1.23.0-rc1 or 2024.2. Less than 0 when the first is the older one.
export function compareVersions(one: string, two: string): number {
  const [a, b] = [one, two].map((text) => { const [main, rc] = text.split("-rc"); return [...main.split(".").map(Number), ...Array(4).fill(0)].slice(0, 4).concat(rc === undefined ? Infinity : Number(rc)); });
  const at = a.findIndex((n, i) => n !== b[i]);
  return at < 0 ? 0 : a[at] < b[at] ? -1 : 1;
}
