import { storePath } from "./store-path";
import { testBucket } from "./bucket";
import { asJob, inside } from "./depot-place";
import { linkedFolder } from "./depots";
import { ask, FILES, json } from "./drive";
import { matchedFolder } from "./end-folders";
import { folderPath } from "./folder-name";
import { testPath } from "./folder";
import { testClient, testDriveFolder } from "./google";
import { placesOf } from "./places";
import { checkedDriveRoom, storeRoom } from "./room";
import { signsIn } from "./steps";
import type { Data } from "./store";
import type { Job } from "./types";
import { driveFolderId, lacking } from "./validate";

// Concurrent cards using the same credentials can share one refresh.
const clients = new Map<string, Promise<string>>();
async function client(job: Job) {
  const { clientId, clientSecret, refreshToken } = job.drive!;
  const key = JSON.stringify([clientId, clientSecret, refreshToken]);
  const checking = clients.get(key);
  if (checking) return checking;
  const pending = testClient(job, clientId, undefined, true).finally(() => clients.delete(key));
  clients.set(key, pending);
  return pending;
}

// A new selection has no saved child ID. Only look it up, never create or rename it.
async function child(job: Job, sub: string) {
  let parent = driveFolderId(job.drive!.folder);
  for (const part of sub.split("/")) {
    const name = part.replaceAll("'", "\\'");
    const query = new URLSearchParams({ q: `'${parent}' in parents and name='${name}' and trashed=false`, fields: "files(id)", supportsAllDrives: "true", includeItemsFromAllDrives: "true" });
    const { files } = await json<{ files: { id: string }[] }>(await ask(job, FILES + "?" + query));
    if (files.length !== 1) throw new Error(files.length ? "이미 사용 중인 폴더" : "폴더가 없음");
    parent = files[0].id;
  }
  return "https://drive.google.com/drive/folders/" + parent;
}

export async function checkShared(data: Data, body: { job?: string; depot?: string; place?: string; sub?: string; matchTail?: boolean; preview?: boolean }) {
  const owner = data.jobs.find((j) => j.id === body.job);
  const depot = data.depots?.find((d) => d.id === body.depot);
  if (!owner || !depot || depot.pending || !!depot.copy !== !!body.place?.startsWith("copy_")) throw new Error("저장소 확인 불가");
  if (body.matchTail === true) return { sub: matchedFolder(data, owner, depot) };
  const missing = lacking(depot);
  if (missing) throw new Error(missing);
  const sub = folderPath(body.sub);
  const job = { ...asJob(depot), ...inside(depot, sub, false) };
  if (!job.drive && sub.includes("/")) await storePath(depot.dest, sub);
  if (!job.drive) return { message: await testPath(job.dest, "save"), room: await storeRoom(job.dest) };
  if (job.drive.s3) {
    const message = await testBucket(job.drive.s3, body.preview === true);
    return { message, room: signsIn(job.drive.s3) ? await checkedDriveRoom(job) : undefined };
  }
  const saved = placesOf(owner).find((p) => p.id === (body.place ?? "first") && p.depot?.id === depot.id && p.depot.sub === sub);
  const link = depot.copy && linkedFolder(data, depot, owner.id);
  const address = link && link.sub === sub ? link.address : saved?.drive?.folder;
  await client(job);
  await testDriveFolder(job, address || await child(job, sub), false, true);
  return { message: "정상", room: await checkedDriveRoom(job) };
}
