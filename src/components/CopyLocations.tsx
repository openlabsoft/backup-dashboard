import { createContext, type ReactNode, useContext, useEffect, useEffectEvent, useState } from "react";
import { sameCopy, type StoredCopy } from "@/lib/copy-identity";
import type { Page } from "@/lib/pages";
import { fileOf, plainName } from "@/lib/steps";
import type { JobView, LogEntry } from "@/lib/types";
import { ask } from "./ask";
import { Depots, isCopy, StorePcs } from "./depots";
import styles from "./Eggs.module.css";
import { Sign } from "./Icon";
import { at, pcNameOf } from "./me";
import { everyPage, paged, query } from "./paged";
import { OURS } from "@/lib/virtual-id";
import Tip from "./Tip";

type Mark = StoredCopy & { offline: boolean };
const Locations = createContext(new Map<string, Mark[]>());
// Only the last successful look in this page is used while a PC is away.
const last = new Map<string, StoredCopy[]>();

export function CopyLocations({ job, revision, children }: { job: JobView; revision: number; children: ReactNode }) {
  const list = useContext(StorePcs), depots = useContext(Depots);
  const home = job.pc ?? "", virtual = job.id.startsWith(OURS);
  const pcs = (list.length ? list : [{ id: home, name: pcNameOf(home), online: true }]).filter((p) =>
    p.id === home || (virtual || !p.id.startsWith(OURS)) && (!p.online || depots[p.id]?.some(isCopy)));
  const key = JSON.stringify(pcs.map((p) => [p.id, p.online]));
  const [known, setKnown] = useState(new Map<string, StoredCopy[]>());
  const [turn, setTurn] = useState(0);
  const read = useEffectEvent(async (signal: AbortSignal) => {
    const pending = pcs.filter((p) => p.online);
    const card = job.id;
    const next = async () => {
      while (pending.length && !signal.aborted) {
        const pc = pending.shift()!;
        const id = `${card} ${pc.id}`;
        const clear = () => setKnown((prev) => {
          if (!prev.has(id)) return prev;
          const next = new Map(prev);
          next.delete(id);
          return next;
        });
        try {
          const copies = await everyPage((after) => paged<Page<StoredCopy>>(pc.id, `/api/disks/copies/${card}/page${query({ after })}`, async () => {
              const items = (await ask<{ copies: StoredCopy[] }>(at(pc.id, `/api/disks/copies/${card}`))).copies ?? [];
              return { items, total: items.length };
            }), (one) => JSON.stringify([one.name, one.title, one.made, one.bytes]));
          if (signal.aborted) return;
          if (copies.length) {
            last.set(id, copies);
            setKnown((prev) => new Map(prev).set(id, copies));
          } else {
            last.delete(id);
            clear();
          }
        } catch { if (!signal.aborted) clear(); }
      }
    };
    await Promise.all(Array.from({ length: Math.min(6, pending.length) }, next));
  });
  useEffect(() => {
    const changed = (event: Event) => { if ((event as CustomEvent).detail === job.id) setTurn((n) => n + 1); };
    window.addEventListener("copies-changed", changed);
    return () => window.removeEventListener("copies-changed", changed);
  }, [job.id]);
  useEffect(() => {
    const controller = new AbortController();
    void read(controller.signal);
    return () => controller.abort();
  }, [job.id, job.copying?.ended?.at, key, revision, turn]);

  const marks = new Map<string, Mark[]>();
  for (const pc of pcs) {
    const id = `${job.id} ${pc.id}`;
    for (const item of (pc.online ? known : last).get(id) ?? []) {
      const own = marks.get(plainName(item.name)) ?? [];
      own.push({ ...item, title: [pc.name, item.title].filter(Boolean).join(" "), offline: !pc.online });
      marks.set(plainName(item.name), own);
    }
  }
  return <Locations.Provider value={marks}>{children}</Locations.Provider>;
}

export function CopySign({ entry }: { entry?: LogEntry }) {
  const marks = useContext(Locations);
  const found = entry ? [...new Set([fileOf(entry.message), ...Object.values(entry.names ?? {})])].flatMap((name) =>
    name ? (marks.get(plainName(name)) ?? []).filter((m) => sameCopy(m, { made: entry.at, bytes: entry.names || m.name !== name ? undefined : entry.size })) : []) : [];
  const titles = [...new Set(found.map((m) => m.title))];
  return <span className={styles.copySlot}>
    {!!titles.length && <Tip pin tone="copies" head={titles.join("\n")} sub={found.some((m) => m.offline) ? "지금 연결 되지 않음" : undefined}><Sign of="copy" /></Tip>}
  </span>;
}
