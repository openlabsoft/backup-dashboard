import { useEffect, useRef, useState } from "react";
import type { MachineView } from "@/lib/types";
import { ask } from "./ask";
import Bubble from "./Bubble";
import { bytes, time } from "./format";
import styles from "./Machine.module.css";
import { at } from "./me";

const Bar = ({ name, total, free }: { name: string; total: number; free: number }) => (
  <li><b>{name}</b><i aria-hidden="true"><span style={{ width: `${Math.round((1 - free / total) * 100)}%` }} data-full={free / total < 0.1 || undefined} /></i><small>{`${bytes(free)} 남음 / ${bytes(total)}`}</small></li>
);

function About({ pc, name }: { pc?: string; name: string }) {
  const [seen, setSeen] = useState<MachineView | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let left = false;
    ask<MachineView>(at(pc, "/api/settings/pc")).then((m) => { if (!left) setSeen(m); }, (e: Error) => { if (!left) setError(e.message); });
    return () => { left = true; };
  }, [pc]);
  const facts: [string, string | undefined][] = [
    ["운영체제", seen?.system], ["CPU", seen && `${seen.cpu} (${seen.cores} 스레드)`], ["IP 주소", seen?.addresses.join(", ")],
    ["PC 켠 시각", seen && time(seen.since)], ["설치 폴더", seen?.folder], ["Node.js", seen?.node],
  ].map(([label, value]) => [label!, value ?? undefined]);
  return (
    <div className={styles.about}>
      <h3>{name}</h3>
      {error && <p role="alert">{error}{pc && <small>PC 정보는 그 PC도 206 버전부터 가능</small>}</p>}
      <dl>{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value || "\u00a0"}</dd></div>)}</dl>
      {seen && <ul><Bar name="메모리" {...seen.memory} />{seen.disks.map((d) => <Bar key={d.name} {...d} />)}</ul>}
    </div>
  );
}

// The name of a PC wherever it stands. A press tells what kind of PC it is, in a bubble at it. `pc`: none for the one that was asked.
export default function Machine({ pc, name, className = "", children }: { pc?: string; name: string; className?: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const frame = useRef<HTMLElement | null>(null);
  const turn = () => setOpen(!open);
  return (
    <>
      <span ref={(it) => { frame.current = it?.parentElement ?? null; }} role="button" tabIndex={0} aria-expanded={open} title={`${name} · PC 정보`} className={`${styles.press} ${className}`}
        onClick={turn} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); turn(); } }}>{children}</span>
      {open && <Bubble below frame={frame} onClose={() => setOpen(false)}><About pc={pc} name={name} /></Bubble>}
    </>
  );
}
