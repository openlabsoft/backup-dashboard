import { useEffect, useEffectEvent, useState } from "react";
import { tr } from "@/i18n";
import type { JobView, RoomView, Sum, Took } from "@/lib/types";
import { ask } from "./ask";
import { bytes } from "./format";
import { stateOf } from "./Lying";
import styles from "./Takes.module.css";
import Tip, { type Told } from "./Tip";

// What the folders of a card take up. Only asked for while their lines are seen, and again once something was saved or deleted.
// A PC with an older version does not know it: then nothing is shown.
export function useTakes(job: JobView) {
  const [box, setBox] = useState<HTMLElement | null>(null), [seen, setSeen] = useState(false), [sizes, setSizes] = useState<Record<string, Took>>({});
  useEffect(() => {
    if (!box) return;
    const watch = new IntersectionObserver((all) => setSeen(all.at(-1)!.isIntersecting));
    watch.observe(box);
    return () => { watch.disconnect(); setSeen(false); };
  }, [box]);
  const read = useEffectEvent((wait: boolean) => ask<{ sizes: Record<string, Took> }>(`/api/jobs/${job.id}/takes${wait ? "?look=wait" : ""}`));
  const state = stateOf(job), at = JSON.stringify([job.tempDir, job.preTemp, job.dest, job.drive?.folder, job.more]);
  useEffect(() => {
    if (!seen) return;
    let timer: ReturnType<typeof setTimeout> | undefined, left = false, pause = 300;
    const go = (wait: boolean) => void read(wait).then(({ sizes: now }) => {
      if (left) return;
      setSizes(now);
      if (!Object.values(now).some((one) => one.state === "looks" || one.again)) return;
      timer = setTimeout(go, pause, true);
      pause = Math.min(pause * 1.6, 8000);
    }, () => { /* what was known stays */ });
    go(false);
    return () => { left = true; clearTimeout(timer); };
  }, [seen, job.id, state, at]);
  return { box: setBox, sizes };
}

// Two numbers as soon as there is something else than backup files.
const headOf = ({ bytes: size, files, backups }: Took & Sum) => (!backups || backups.files === files ? said({ bytes: size, files }) : tr("{0}, 총 파일 {1}개, 백업 파일 {2}개").replace("{0}", () => bytes(size)).replace("{1}", () => files.toLocaleString("en-US")).replace("{2}", () => backups.files.toLocaleString("en-US")));
const said = ({ bytes: size, files }: Sum) => tr("{0}, 파일 {1}개").replace("{0}", () => bytes(size)).replace("{1}", () => files.toLocaleString("en-US"));
// The original is counted with its free space, see room.ts: without what is left out, and not each time anew. A PC with an older version tells only the size.
export function ofOriginal(room?: RoomView): Took | undefined {
  if (!room) return;
  if (room.pathFault?.reason === "missing") return { state: "none" };
  if (room.size === undefined) return { state: room.unsized ? "unknown" : "looks" };
  return { state: "done", bytes: room.size, files: room.files };
}
// One folder of a card, below its name. sub: what of it is counted.
export default function Takes({ of, sub = "폴더 전체 용량, 하위 폴더 포함" }: { of?: Took; sub?: string }) {
  if (!of) return null;
  if (of.state === "looks") return <small className={styles.takes} data-looks>세는 중</small>;
  const { backups, mine, ours, others } = of, far = backups && mine && { files: backups.files - mine.files, bytes: backups.bytes - mine.bytes };
  const rows: NonNullable<Told["rows"]> = [
    ...(backups && mine && (of.files !== mine.files) ? [["이 카드의 백업 파일", mine], ["다른 카드나 저장소의 백업 파일", far], ["백업 대시보드가 쓰는 파일", ours], ["다른 파일", others]] as [string, Sum | undefined][] : []).flatMap(([name, sum], i): [string, string][] => (sum?.files ? [[name, said(sum)]] : i ? [] : [[name, "없음"]])),
    ...(of.own ? [["이 백업 카드", of.own.files ? said(of.own) : "없음"] as [string, string]] : []),
    ...(of.cards ? [["이 폴더를 쓰는 백업 카드", `${of.cards}개`] as [string, string]] : []),
    ...(of.missed ? [["읽지 못한 폴더나 파일", "있음"] as [string, string]] : []),
  ];
  const text = of.state === "none" ? "폴더 없음" : of.state === "unknown" ? "용량 모름" : of.files ? headOf(of as Took & Sum) : of.files === undefined && of.bytes ? bytes(of.bytes) : "비어 있음";
  return <Tip as="small" className={styles.takes} data-state={of.state === "done" && (of.files || (of.files === undefined && of.bytes)) ? undefined : "plain"} head={of.state === "unknown" ? of.no ?? text : text}
    sub={of.state === "done" ? sub : of.state === "unknown" ? "용량 모름" : undefined} rows={rows}>{text}</Tip>;
}
