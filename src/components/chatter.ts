import { useEffect, useRef, useState } from "react";
import { bytes, clock, took } from "./format";
import type { JobView } from "@/lib/types";

// The backups in the queue are little creatures: now and then one of them hops and says how it stands. Facts only: no small talk, and nothing the person is told to do.
export type Mood = "running" | "queued" | "ok" | "failed" | "off" | "next";
const SPEAKS = 4200; // ms: how long a line stays
const PAUSE = [7000, 13000]; // ms: at least and at most between two of them

// What one could say. `days`: how many until it is its turn.
function lines(job: JobView, mood: Mood, days: number): string[] {
  if (mood === "running") return ["백업 중", ...(job.detail ? [job.detail] : [])];
  if (mood === "queued") return ["차례 대기"];
  if (mood === "failed") return ["백업 실패"];
  if (mood === "off") return ["취소됨"];
  if (mood === "ok") return ["백업 완료", ...(job.size ? [`용량 ${bytes(job.size)}`] : []), ...(job.durationMs ? [`걸린 시간 ${took(job.durationMs)}`] : [])];
  const at = job.time ? ` ${clock(job.time)}` : "";
  return [days <= 0 ? `오늘${at} 백업` : days === 1 ? `내일${at} 백업` : `${days}일 뒤 백업`];
}

const pick = <T,>(from: T[]) => from[Math.floor(Math.random() * from.length)];

// Which of them speaks now, and what. Quiet while the page is not seen, a popup is open, or the person wants no motion.
export function useChatter(who: { id: string; job: JobView; mood: Mood; days: number }[]) {
  const [said, say] = useState<{ id: string; text: string } | null>(null);
  const latest = useRef(who);
  useEffect(() => { latest.current = who; });
  useEffect(() => {
    let last = "";
    let timer: ReturnType<typeof setTimeout>;
    const later = (ms = PAUSE[0] + Math.random() * (PAUSE[1] - PAUSE[0])) => { timer = setTimeout(speak, ms); };
    const speak = () => {
      const still = document.hidden || !!document.querySelector("dialog[open], [popover][role=status], [data-tori] [role=status]") || matchMedia("(prefers-reduced-motion: reduce)").matches;
      const others = latest.current.filter((one) => one.id !== last);
      const one = still ? undefined : pick(others.length ? others : latest.current);
      if (!one) return later();
      last = one.id;
      say({ id: one.id, text: pick(lines(one.job, one.mood, one.days)) });
      timer = setTimeout(() => { say(null); later(); }, SPEAKS);
    };
    later(2500);
    return () => clearTimeout(timer);
  }, []);
  return said;
}
