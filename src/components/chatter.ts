import { useEffect, useRef, useState } from "react";
import { bytes, clock, took } from "./format";
import type { JobView } from "@/lib/types";

// The backups in the queue are little creatures: now and then one of them hops and says something.
export type Mood = "running" | "queued" | "ok" | "failed" | "off" | "next";
export const SPEAKS = 4200; // ms: how long a line stays
const PAUSE = [7000, 13000]; // ms: at least and at most between two of them

// What one could say. `days`: how many until it is its turn.
function lines(job: JobView, mood: Mood, days: number): string[] {
  if (mood === "running") return ["영차, 영차!", "지금 열심히 옮기고 있어요!", "조금만 기다려 주세요!"];
  if (mood === "queued") return ["줄 서 있어요!", "다음은 저예요!"];
  if (mood === "failed") return ["으앙, 실패했어요. 한번 봐 주세요!", "저를 누르면 카드로 가요!"];
  if (mood === "off") return ["이번에는 쉬었어요.", "다음에는 꼭 할게요!"];
  if (mood === "ok") return ["오늘 할 일 끝!", "잘 저장해 뒀어요. 안심하세요!", ...(job.size ? [`${bytes(job.size)}나 옮겼어요!`] : []), ...(job.durationMs ? [`${took(job.durationMs)} 걸렸어요!`] : [])];
  if (days <= 0) return ["이따가 제 차례예요!", "준비 운동 중이에요!", ...(job.time ? [`${clock(job.time)}에 시작해요!`] : [])];
  if (days === 1) return ["내일 봐요!", "내일은 제 차례예요!", "오늘은 푹 쉴게요."];
  return ["쿨쿨…", `${days}일 뒤에 깨워 주세요.`, "아직 멀었네요. 하암…", "파일은 걱정 마세요!"];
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
