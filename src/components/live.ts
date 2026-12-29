import { useEffect, useState } from "react";
import type { Act, JobView, NotifyView, TrashView } from "@/lib/types";

const AGAIN = 1500; // ms

// The list as the program sends it, at once when something changes. Connects again by itself.
export function useLive() {
  const [jobs, setJobs] = useState<JobView[] | null>(null);
  const [acts, setActs] = useState<Act[]>([]);
  const [trash, setTrash] = useState<TrashView[]>([]);
  const [notify, setNotify] = useState<NotifyView>();
  const [waiting, setWaiting] = useState(0); // people who want to join; only the administrator is told
  const [problem, setProblem] = useState("");
  useEffect(() => {
    let socket: WebSocket;
    let timer: ReturnType<typeof setTimeout>;
    let left = false;
    const connect = () => {
      socket = new WebSocket(`${location.origin.replace("http", "ws")}/api/live`);
      socket.onmessage = (e) => {
        const news = JSON.parse(e.data) as { jobs?: JobView[]; acts?: Act[]; trash?: TrashView[]; notify?: NotifyView; waiting?: number; error?: string };
        if (news.jobs) setJobs(news.jobs);
        if (news.acts) setActs(news.acts);
        if (news.trash) setTrash(news.trash);
        if (news.notify) setNotify(news.notify);
        setWaiting(news.waiting ?? 0);
        setProblem(news.error ?? "");
      };
      socket.onclose = (e) => {
        if (left) return;
        if (e.code === 1008) return location.reload(); // signed out: the page asks to sign in
        setProblem("프로그램에 연결할 수 없습니다. 꺼져 있는지 확인하세요.");
        timer = setTimeout(connect, AGAIN);
      };
    };
    connect();
    return () => {
      left = true;
      clearTimeout(timer);
      socket.close();
    };
  }, []);
  return { jobs, acts, trash, notify, waiting, problem };
}
