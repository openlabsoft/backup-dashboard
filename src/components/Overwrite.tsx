import { useEffect, useRef, useState } from "react";
import type { Standing } from "@/lib/disk-moves";
import { ask } from "./ask";
import { explain } from "./explain";
import { bytes, timestamp } from "./format";
import { HAS, SAME } from "./lines-of";
import styles from "./Overwrite.module.css";

// What lies in a store already under the name of the file that was put on it, asked once. Undefined until it is known. When there is nothing to overwrite a bubble at `anchor` says why, and it is over.
export function useStanding(route: { url: string; body: object } | undefined, anchor: HTMLElement | undefined, onNone: () => void) {
  const [look, setLook] = useState<Standing>(), none = useRef(onNone), asked = useRef(route);
  useEffect(() => { none.current = onNone; });
  useEffect(() => {
    if (!asked.current) return;
    let left = false;
    const over = (why: string) => { if (left) return; if (anchor) explain(anchor, why); none.current(); };
    ask<Standing>(asked.current.url, "POST", asked.current.body).then((its) => { if (!its.there || its.same) over(its.same ? SAME : HAS); else if (!left) setLook(its); }, (e: Error) => over(e.message));
    return () => { left = true; };
  }, [anchor]);
  return look;
}

// The file that is sent and the one that is there, side by side. What is not the same stands out.
export function Compare({ look, from, to }: { look?: Standing; from?: string; to: string }) {
  const { sent, there } = look ?? {}, alike = !!sent && !!there && bytes(sent.bytes) === bytes(there.bytes) && sent.bytes !== there.bytes; // so near to each other that only all digits tell
  const size = (one?: { bytes: number }) => (!one ? "\u00a0" : alike ? `${one.bytes.toLocaleString()}B` : bytes(one.bytes)), when = (one?: { at?: string } | null) => (!look ? "\u00a0" : one?.at ? timestamp(one.at) : "모름");
  const other = { size: !!sent && !!there && sent.bytes !== there.bytes, at: !!look && when(sent) !== when(there) };
  const side = (name: string, where: string | undefined, one: { bytes: number; at?: string } | null | undefined, than: { at?: string } | null | undefined) => (
    <section aria-busy={!look || undefined}>
      <small>{name}</small><b title={where}>{where || "\u00a0"}</b>
      <p data-other={other.size || undefined}>{size(one ?? undefined)}</p>
      <p data-other={other.at || undefined}>{when(one)}{other.at && one?.at && than?.at && one.at > than.at && <em>최신</em>}</p>
    </section>
  );
  return <div className={styles.compare}>
    {side("보낼 파일", from, sent, there)}
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 12h15M13 6l6 6-6 6" /></svg>
    {side("지금 있는 파일", to, there, sent)}
  </div>;
}