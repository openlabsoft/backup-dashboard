import { receiveLists } from "@/lib/list-parts";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Lines } from "@/lib/latest-lines";
import { type Ahead, type Model, PARTS, type Part, type Rest, take, type Whole } from "@/lib/news";
import type { Act, DepotView, JobView, NotifyView, PcsView, TrashView, UpdateView } from "@/lib/types";
import { receiveTransfers } from "./transfers";
import { learn } from "./me";
import { arriving } from "./news";
import { language } from "@/i18n";
import { listen } from "./virtual-line";

const AGAIN = 1500; // ms
const PACE = 200; // ms between two looks at the list while the rest of many cards comes in

// The list as the program sends it, at once when something changes: everything when the page opens, then only what is different. Connects again by itself.
export function useLive() {
  const connection = useRef<WebSocket | null>(null);
  const selection = useRef('{"cards":[]}');
  const selectCards = useCallback((cards: string[] | null) => {
    const next = JSON.stringify({ cards });
    if (selection.current === next) return;
    selection.current = next;
    if (connection.current?.readyState === WebSocket.OPEN) connection.current.send(next);
  }, []);
  const [jobs, setJobs] = useState<JobView[] | null>(null);
  const [pcs, setPcs] = useState<PcsView>({ list: [], bosses: [] });
  const [depots, setDepots] = useState<Record<string, DepotView[]>>({});
  const [acts, setActs] = useState<Act[]>([]);
  const [trash, setTrash] = useState<TrashView[]>([]);
  const [lines, setLines] = useState<Lines>();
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
    let first: Whole | null = null; // of everything, until the rest of it is there
    let drawn = 0; // when the cards were shown last
    let asked = false; // for everything, because something is missing in between
    const connect = () => {
      model = null;
      asked = false;
      socket = new WebSocket(`${location.origin.replace("http", "ws")}/api/live?parts=${PARTS}&cuts=1&cards=1&lang=${language}`);
      const line = socket, virtual = listen(() => line.send(JSON.stringify({ virtual: true })), (text) => { if (line.readyState === WebSocket.OPEN) line.send(text); });
      connection.current = line;
      socket.onopen = () => line.send(selection.current);
      const receive = receiveLists();
      socket.onmessage = (e) => {
        const packet = receive(JSON.parse(e.data));
        if (!packet) return;
        const message = packet as unknown as (Whole | Part | Rest | Ahead) & Parameters<typeof virtual>[0];
        if (message.virtual || message.extra || message.held) return virtual(message);
        const ahead = model?.ahead, got = take(model, message);
        if (!got) {
          if (!asked) socket.send(JSON.stringify({ whole: true }));
          asked = true;
          return;
        }
        asked = false;
        const { news } = got;
        model = got.model;
        if ("ahead" in message) return;
        if ("cards" in message) {
          if (!message.more && news.jobs) setJobs(news.jobs);
          return;
        }
        const whole = "rest" in message ? first && { ...first, jobs: [...model!.jobs.values()].flat() } : !("part" in message) || !ahead ? message
          : { ...message, jobs: Object.fromEntries(Object.entries(message.jobs ?? {}).map(([pc, bit]) => [pc, { ...bit, set: [...(ahead.get(pc) ?? []), ...bit.set] }])) };
        if (!("rest" in message)) first = "more" in message && message.more ? message : null;
        arriving("real", "rest" in message ? !message.last : !!first);
        if (whole && !first || ("rest" in message && message.last && whole)) receiveTransfers(whole);
        if ("rest" in message && !message.last && performance.now() - drawn < PACE) return;
        drawn = performance.now();
        if ("rest" in message && model) Object.assign(news, { jobs: model.pcs.flatMap(({ id }) => model!.jobs.get(id) ?? []), trash: model.pcs.flatMap(({ id }) => model!.trash.get(id) ?? []) });
        // Which PC each of them is on. From an older version all of it comes at once.
        if (news.pcs || news.jobs || news.trash || news.depots) {
          const all = model ? { pcs: model.pcs, jobs: [...model.jobs.values()].flat(), trash: [...model.trash.values()].flat(), depots: model.depots } : { ...news, pcs: news.pcs?.list };
          if (all.pcs) learn(all.pcs, [...(all.jobs ?? []), ...(all.trash ?? []), ...Object.entries(all.depots ?? {}).flatMap(([pc, list]) => list.map(({ id }) => ({ id: `depot-${id}`, pc })))]);
        }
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
        if (news.lines) setLines(news.lines);
        if (news.notify) setNotify(news.notify);
        if (news.update) setUpdate(news.update);
        if ("rest" in message) return;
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
  return { pcs, jobs, depots, acts, trash, lines, notify, waiting, update, problem, selectCards };
}
