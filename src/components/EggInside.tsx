import { useCallback, useEffect, useState } from "react";
import { packNo } from "@/lib/explore-path";
import type { ExploreInside } from "@/lib/explore-types";
import type { Shape } from "@/lib/file-kind";
import { OURS } from "@/lib/virtual-id";
import { ask } from "./ask";
import { fileLink, type Sought } from "./explorer/link";
import { over } from "./EggMenu";
import FilesInside from "./FilesInside";
import { Sign } from "./Icon";
import styles from "./Eggs.module.css";

// What is in a backup, from its egg: the list of its files in a popup, and how many there are.
export const LIST = "파일 목록 보기";
export const listLink = (to: Sought) => fileLink({ ...to, open: true });
// Why it cannot be opened. Empty: it can.
export const listNo = ({ job, name }: Sought, shape?: Shape) => (job.startsWith(OURS) ? "가상 백업 파일은 열어 보기 불가" : !name || shape === "folder" ? "" : packNo(name) ?? "zip 파일이 아님");
export function ListFiles({ to, shape }: { to: Sought; shape?: Shape }) {
  const [on, setOn] = useState<HTMLElement>();
  return <>
    <button type="button" aria-haspopup="dialog" onClick={(e) => setOn(e.currentTarget)}><Sign of="lines" />{LIST}</button>
    {on && over(on, <FilesInside to={to} shape={shape} onClose={() => setOn(undefined)} />)}
  </>;
}

// As many kinds as there is room for in the line, the most frequent first.
function Kinds({ kinds, more }: Pick<ExploreInside, "kinds" | "more">) {
  const [text, setText] = useState("");
  const box = useCallback((node: HTMLElement | null) => {
    if (!node) return;
    const pen = document.createElement("canvas").getContext("2d");
    const fit = () => {
      if (!pen) return;
      const { fontWeight, fontSize, fontFamily } = getComputedStyle(node), room = node.clientWidth - 3;
      pen.font = `${fontWeight} ${fontSize} ${fontFamily}`; // the short form is empty with figures of one width
      let n = kinds.length, told = "";
      for (; n; n--) {
        told = `(${[...kinds.slice(0, n), ...(more || n < kinds.length ? ["..."] : [])].join(", ")})`;
        if (pen.measureText(told).width <= room) break;
      }
      setText(n ? told : "");
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(node);
    return () => observer.disconnect();
  }, [kinds, more]);
  return <span ref={box} className={styles.kinds} data-keep dir="ltr">{text}</span>;
}

// How many files are in it. undefined: still counted.
export function useInside({ pc, job, place, name }: Sought) {
  const [its, setIts] = useState<ExploreInside | "wrong">();
  useEffect(() => {
    let left = false;
    const go = async () => {
      while (!left) {
        const got = await ask<ExploreInside | { seen: number }>("/api/explore/inside", "POST", { job, place, name }, pc);
        if ("files" in got) { if (!left) setIts(got); return; }
      }
    };
    go().catch(() => { if (!left) setIts("wrong"); });
    return () => { left = true; };
  }, [pc, job, place, name]);
  return its;
}
// The line is there from the start, and its number comes when it is known. A press opens the same list as the button, which does not wait for the number either.
export function FileCount({ to, shape }: { to: Sought; shape?: Shape }) {
  const its = useInside(to), [on, setOn] = useState<HTMLElement>();
  return <><dt>파일 개수</dt><dd className={styles.count} data-waits={!its || its === "wrong" || undefined}>
    <button type="button" aria-haspopup="dialog" title={LIST} onClick={(e) => setOn(e.currentTarget)}>{!its ? "확인 중" : its === "wrong" ? "확인 불가" : <><span>{its.files.toLocaleString()}개</span>{its.kinds.length > 0 && <Kinds {...its} />}</>}</button>
    {on && over(on, <FilesInside to={to} shape={shape} onClose={() => setOn(undefined)} />)}
  </dd></>;
}
