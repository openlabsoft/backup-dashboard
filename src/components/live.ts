import { useEffect, useState } from "react";
import { type Model, PARTS, type Part, take, type Whole } from "@/lib/news";
import type { Act, DepotView, JobView, NotifyView, PcsView, TrashView, UpdateView } from "@/lib/types";
import { receiveTransfers } from "./transfers";
import { learn } from "./me";
import { attend } from "./pretend-mcp";

const AGAIN = 1500; // ms

// The list as the program sends it, at once when something changes: everything when the page opens, then only what is different. Connects again by itself.
export function useLive() {
  const [jobs, setJobs] = useState<JobView[] | null>(null);
  const [pcs, setPcs] = useState<PcsView>({ list: [], bosses: [] });
  const [depots, setDepots] = useState<Record<string, DepotView[]>>({});
  const [acts, setActs] = useState<Act[]>([]);
  const [trash, setTrash] = useState<TrashView[]>([]);
  const [notify, setNotify] = useState<NotifyView>();
  const [waiting, setWaiting] = useState(0); // people who want to join; only the administrator is told
  const [update, setUpdate] = useState<UpdateView>({ reserve: null, going: false });
  const [problem, setProblem] = useState("");
  useEffect(() => {
    let socket: WebSocket;
    let timer: ReturnType<typeof setTimeout>;
    let left = false;
    let model: Model | null = null; // what came so far
    let lastActivity = "";
    let asked = false; // for everything, because something is missing in between
    const connect = () => {
      model = null;
      asked = false;
      socket = new WebSocket(`${location.origin.replace("http", "ws")}/api/live?parts=${PARTS}`);
      attend(socket);
      socket.onmessage = (e) => {
        const message = JSON.parse(e.data) as (Whole | Part) & { virtual?: unknown };
        if (message.virtual) return; // for developer mode alone
        const got = take(model, message);
        if (!got) {
          if (!asked) socket.send(JSON.stringify({ whole: true }));
          asked = true;
          return;
        }
        asked = false;
        const { news } = got;
        model = got.model;
        // Which PC each of them is on. From an older version all of it comes at once.
        if (news.pcs || news.jobs || news.trash || news.depots) {
          const all = model ? { pcs: model.pcs, jobs: [...model.jobs.values()].flat(), trash: [...model.trash.values()].flat(), depots: model.depots } : { ...news, pcs: news.pcs?.list };
          if (all.pcs) learn(all.pcs, [...(all.jobs ?? []), ...(all.trash ?? []), ...Object.entries(all.depots ?? {}).flatMap(([pc, list]) => list.map(({ id }) => ({ id: `depot-${id}`, pc })))]);
        }
        receiveTransfers(message);
        if (news.pcs) { setPcs({ ...news.pcs, bosses: news.pcs.bosses ?? [] }); } // none: the program is still the one before an update
        if (news.jobs) setJobs(news.jobs);
        if (news.depots) setDepots(news.depots);
        if (news.acts) {
          setActs(news.acts);
          const changed = new Set<string>();
          for (const act of news.acts) {
            if (act.id === lastActivity) break;
            if (act.job) changed.add(act.job);
          }
          lastActivity = news.acts[0]?.id ?? "";
          for (const id of changed) window.dispatchEvent(new CustomEvent("copies-changed", { detail: id }));
        }
        if (news.trash) setTrash(news.trash);
        if (news.notify) setNotify(news.notify);
        if (news.update) setUpdate(news.update);
        setWaiting(news.waiting ?? 0);
        setProblem(news.error ?? "");
      };
      socket.onclose = (e) => {
        if (left) return;
        if (e.code === 1008) return location.reload(); // signed out: the page asks to sign in
        setUpdate((last) => ({ ...last, offline: true }));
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
  return { pcs, jobs, depots, acts, trash, notify, waiting, update, problem };
}
