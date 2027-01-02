import type { JobType } from "./types";

// How a backup is tried out: only unpacked, or put back into the program it came from, in a container that is thrown away afterwards.
export type DrillHow = "unzip" | "docker";
export type DrillWay = { how: DrillHow; pc?: string; keep?: boolean; on?: boolean }; // pc: whose Docker, by its id; none for the one where the backup is; keep: what was unpacked stays when it went well; on: and its container stays switched on, never for a set test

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

// What is known of a Docker, and of what would have to be downloaded there. none: not installed; off: installed but not running; bad: anything else, see why.
export type DockLook = { state: "ok" | "none" | "off" | "bad"; why?: string; version?: string; pull?: number; room?: number; name?: string; engine?: string; image?: string; there?: boolean; used?: number }; // engine: the version of Docker itself; image: what the container is made of; there: it is in Docker already; used: what Docker takes on the disk in all, only when it was asked for; room: about what it takes there, in bytes; name: of the PC; version: of the program that is put up; pull: bytes, 0 when it is all there, none when it is not known
export const NO_DOCKER = "도커 설치 필요", DOCKER_OFF = "도커 꺼짐";
export const dockWhy = ({ state, why }: DockLook) => (state === "ok" ? "" : state === "none" ? NO_DOCKER : state === "off" ? DOCKER_OFF : why || "도커를 쓸 수 없음");
// The container of a test, which this program made. gone: whether it was taken away at the end; none as long as that is not known. stays: it was left there on purpose, switched off.
export type BoxKept = { name: string; id: string; image: string; gone?: boolean; stays?: true };
// What a test left on purpose, one of each card: a folder on the PC of the card, or a container.
export type DrillKept = { id: string; at: string; how: DrillHow; file?: string; files?: number; size?: number; dir?: string; pc?: string; dock?: string; box?: BoxKept }; // id: of the test; pc, dock: whose Docker it is in, by its id and its name
// A container that was left, as it is now. starts: it is being switched on; gone: it is not there any more. port: where its program answers, on the PC with that Docker alone; accounts: who can sign in, where that is not everybody; why: what is wrong, or why it cannot be switched on.
export type BoxLive = { state: "on" | "off" | "starts" | "gone"; port?: number; accounts?: string[]; why?: string };
// As it is right now. cpu: percent, of one core; memory, most: what it takes and may take, in bytes; free: room in Docker as it began.
export type BoxSeen = Omit<BoxKept, "gone" | "stays"> & { state: string; began?: string; cpu?: number; memory?: number; most?: number; free?: number };
export type DockFacts = { repos?: number; users?: number; changes?: number; files?: number }; // what was there once it ran
