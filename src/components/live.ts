import { useEffect, useState } from "react";
import type { Act, DepotView, JobView, NotifyView, PcsView, TrashView } from "@/lib/types";
import { learn } from "./me";
import { attend } from "./pretend-mcp";

const AGAIN = 1500; // ms

// The list as the program sends it, at once when something changes. Connects again by itself.
export function useLive() {
  const [jobs, setJobs] = useState<JobView[] | null>(null);
  const [pcs, setPcs] = useState<PcsView>({ list: [], bosses: [] });
  const [depots, setDepots] = useState<Record<string, DepotView[]>>({});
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
      attend(socket);
      socket.onmessage = (e) => {
        const news = JSON.parse(e.data) as { pcs?: PcsView; jobs?: JobView[]; depots?: Record<string, DepotView[]>; acts?: Act[]; trash?: TrashView[]; notify?: NotifyView; waiting?: number; error?: string; virtual?: unknown };
        if (news.virtual) return; // for developer mode alone
        if (news.pcs) { learn(news.pcs.list, [...(news.jobs ?? []), ...(news.trash ?? []), ...Object.entries(news.depots ?? {}).flatMap(([pc, list]) => list.map(({ id }) => ({ id: `depot-${id}`, pc })))]); setPcs({ ...news.pcs, bosses: news.pcs.bosses ?? [] }); } // none: the program is still the one before an update
        if (news.jobs) setJobs(news.jobs);
        if (news.depots) setDepots(news.depots);
        if (news.acts) setActs(news.acts);
        if (news.trash) setTrash(news.trash);
        if (news.notify) setNotify(news.notify);
        setWaiting(news.waiting ?? 0);
        setProblem(news.error ?? "");
      };
      socket.onclose = (e) => {
        if (left) return;
        if (e.code === 1008) return location.reload(); // signed out: the page asks to sign in
        setProblem("프로그램에 연결할 수 없음. 꺼져 있을 수 있음");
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
  return { pcs, jobs, depots, acts, trash, notify, waiting, problem };
}
