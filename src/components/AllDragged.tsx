import { type ReactNode, useLayoutEffect, useEffectEvent, useState } from "react";
import type { Lying } from "@/lib/lying";
import type { JobView, Look } from "@/lib/types";
import { type Dragged, useDragged } from "./Dragged";
import styles from "./Dragged.module.css";
import { Together } from "./EggMenu";
import { linesOf } from "./lines-of";
import { liesAt, useEvery } from "./Lying";

// The eggs in the popup with all files of a card can be dragged to its permanent stores too: to their boxes there, or to the bottom of the window. A ticked one takes all ticked ones along, each once, from the box it was taken from or else the first that has it.
type Way = { held?: string; row: (line: string) => Partial<ReturnType<Dragged["row"]>>; lies: (place: string, name?: string) => string | undefined; stray: (place: string, n: number) => Lying["eggs"][number] | undefined; look: (place: string, name?: string) => Look | undefined; locked: (place: string) => number | undefined; again: () => void }; // lies: how the egg of that file there is called; stray: one of those there that the log does not know
export default function AllDragged({ job, ticked, revision, onLift, onDone, children }: { job: JobView; ticked: Map<string, { in: string[]; names?: Record<string, string> }>; revision: number; onLift: () => void; onDone: () => void; children: (way: Way) => ReactNode }) {
  const every = useEvery(job, revision), lines = linesOf(job), [layer, setLayer] = useState<HTMLElement | null>(null);
  const lies = (place: string, name?: string) => { const its = name && every.by.get(place)?.eggs.find((one) => one.name === name); return its ? liesAt(place, its.id) : undefined; };
  const look = (place: string, name?: string) => (name ? every.by.get(place)?.eggs.find((one) => one.name === name)?.spots[0].file : undefined);
  const stray = (place: string, n: number) => every.by.get(place)?.eggs.filter((one) => !one.spots[0].file.at)[n];
  const partyOf = (id: string) => {
    const [line] = id.split("\n");
    const ids = [...ticked].flatMap(([name, one]) => { const from = one.in.includes(line) ? line : one.in[0]; return lies(from, one.names?.[from] ?? name) ?? []; });
    return ids.includes(id) ? ids : [id];
  };
  const { frame, row, held, several, shown } = useDragged(job, every, lines, { popup: layer, partyOf, onDone });
  const lift = useEffectEvent(onLift);
  useLayoutEffect(() => {
    if (!held || !layer) return;
    lift();
    layer.showPopover(); // now, so that it is above the popup, which opened after it was drawn
    return () => layer.hidePopover();
  }, [held, layer]);
  return <>
    <Together value={several}><div ref={frame}>{children({ lies, look, locked: (place) => every.by.get(place)?.locked, stray, again: every.again, held, row: (id) => (lines.some((one) => one.id === id) ? row(id) : {}) })}</div></Together>
    <div ref={setLayer} popover="manual" className={styles.layer} />
    {layer && shown}
  </>;
}
