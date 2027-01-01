import fs from "node:fs/promises";
import os from "node:os";
import { addresses } from "./login";
import { windows } from "./platform";
import type { MachineView } from "./types";

// What kind of PC this is, for the bubble under its name. Looked up anew each time.
const soon = <T>(work: Promise<T>) => Promise.race([work.catch(() => null), new Promise<null>((done) => setTimeout(() => done(null), 2000).unref())]); // a share that is gone can take minutes to say so

export async function disks() {
  // A and B are floppy disks.
  const all = windows ? [..."CDEFGHIJKLMNOPQRSTUVWXYZ"].map((c) => `${c}:\\`) : ["/", ...(await Promise.all(["/Volumes", "/mnt", "/media"].map((dir) => soon(fs.readdir(dir)).then((names) => (names ?? []).map((n) => `${dir}/${n}`))))).flat()];
  const seen = await Promise.all(all.map(async (name) => {
    const [s, at] = await Promise.all([soon(fs.statfs(name)), soon(fs.stat(name))]);
    return s && at && s.blocks ? { name: windows ? name.slice(0, 2) : name, total: s.blocks * s.bsize, free: s.bavail * s.bsize, dev: at.dev } : null;
  }));
  // A folder that is no disk of its own is on one that is told already.
  return seen.filter((d) => d !== null).filter((d, i, list) => windows || list.findIndex((one) => one.dev === d.dev) === i).map(({ name, total, free }) => ({ name, total, free }));
}

export async function machine(): Promise<MachineView> {
  const cpus = os.cpus();
  return {
    system: windows ? os.version() : `${os.type() === "Darwin" ? "macOS" : os.type()} ${os.release()}`,
    cpu: cpus[0]?.model.trim() ?? "", cores: cpus.length,
    memory: { total: os.totalmem(), free: os.freemem() },
    disks: await disks(), addresses: addresses().map((a) => new URL(a).hostname), since: new Date(Date.now() - os.uptime() * 1000).toISOString(),
    folder: process.cwd(), node: process.versions.node,
  };
}
