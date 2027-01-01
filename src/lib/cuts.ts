import { FIXED } from "./fixed";
import { createHash } from "node:crypto";
import { connection } from "./google";
import { tellCut } from "./notify";
import { drivesIn, placesOf } from "./places";
import { cloudName } from "./steps";
import { addAct, type Data, read, update } from "./store";

// A cloud that no longer lets this program in would only be noticed when a backup fails. So it is told at once, and when Google will end a connection by itself, two days before.
const SOON = FIXED.cutSoon;
const mark = (secret: string) => createHash("sha256").update(secret).digest("hex").slice(0, 16); // the connection itself is not written down twice

function look({ jobs, depots, cuts = {} }: Data) {
  let next = Infinity;
  const all = new Map<string, { cloud: string; ends?: string; level: 1 | 2; names: string[] }>();
  const known = new Set(drivesIn({ jobs, depots }).flatMap((d) => d.s3?.secretKey ?? d.refreshToken ?? []).map(mark));
  for (const job of jobs) for (const { drive } of placesOf(job).filter((p) => !p.placeOff)) {
    const secret = drive && (drive.s3 ? drive.s3.secretKey : drive.refreshToken);
    if (!drive || !secret) continue;
    const gone = connection(drive) === "expired";
    if (!gone && !(drive.ends && Date.parse(drive.ends) - Date.now() < SOON)) {
      if (drive.ends) next = Math.min(next, Date.parse(drive.ends) - SOON + 1);
      continue;
    }
    const id = mark(secret), one = all.get(id) ?? { cloud: drive.s3 ? cloudName(drive) : "구글 드라이브 API", ends: drive.ends, level: gone ? 2 as const : 1 as const, names: [] };
    if (!one.names.includes(job.name)) one.names.push(job.name);
    all.set(id, one);
  }
  const fresh = [...all].filter(([id, { level }]) => (cuts[id] ?? 0) < level);
  return { cuts, known, fresh, over: !fresh.length && Object.keys(cuts).every((id) => known.has(id)), next };
}
// When there is something to tell: at once, or when the next connection comes to its last days.
export const cutsAt = (data: Data) => { const { over, next } = look(data); return over ? next : 0; };

export async function tellCuts() {
  const { cuts, known, fresh, over } = look(await read());
  if (over) return;
  await update((d) => {
    d.cuts = { ...Object.fromEntries(Object.entries(cuts).filter(([id]) => known.has(id))), ...Object.fromEntries(fresh.map(([id, { level }]) => [id, level])) };
    for (const [, { cloud, level }] of fresh) addAct(d, null, level === 2 ? `${cloud} 연결 끊김. 설정에서 다시 연결 필요` : `${cloud} 연결 곧 끊김`, "failed");
  });
  for (const [, { cloud, ends, level, names }] of fresh) tellCut(cloud, level === 2 ? undefined : ends, names);
}
