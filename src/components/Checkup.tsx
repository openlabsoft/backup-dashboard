import { pollAfter } from "./poll";
import { createContext, Fragment, useEffect, useState } from "react";
import type { CheckUse, JobView } from "@/lib/types";
import { ordinaryOf, placesOf } from "@/lib/places";
import { isAway, isBuilder, isHeld } from "@/lib/held";
import { alsoOf, cloudName, needsTemp } from "@/lib/steps";
import { missing } from "./missing-settings";
import { type Answer, check } from "./check";
import { TYPE_NAME } from "./kinds";
import { exe } from "./me";
import styles from "./Backups.module.css";

// How the test of the saved settings of one backup went; of: the settings that were tested.
type StoreAnswer = Answer & { order: number; depot: string; sub: string; label: string; drive: boolean };
type Base = { problems: string[] | null; unreadable?: string[] };
export type Checked = Base & { of: string; stores?: Record<string, StoreAnswer>; base?: Base }; // null: still testing

let order = 0;
export const nextCheck = () => ++order;
export const StoreChecks = createContext<{ job: JobView; checked?: Checked; tell: (place: string, result: StoreAnswer) => void } | null>(null);

// A card check can finish after the form has already tested one of its places.
export function combine(before: Checked | undefined, incoming: Checked) {
  if (!incoming.stores) return incoming;
  const base = incoming.base ?? { problems: incoming.problems, unreadable: incoming.unreadable };
  const stores = { ...incoming.stores };
  const problems = [...base.problems ?? []], unreadable = [...base.unreadable ?? []];
  for (const [place, result] of Object.entries(stores)) {
    const last = before?.stores?.[place];
    if (last && last.order > result.order) stores[place] = last;
    const answer = stores[place];
    if (!answer.good && !answer.temporary) problems.push(answer.label + ": " + answer.text);
    if (!answer.good && answer.drive) unreadable.push(place);
  }
  return { of: incoming.of, base, stores, problems, unreadable };
}

export function storeLabel(job: JobView, place: string) {
  const places = ordinaryOf(job);
  return places.length > 1 ? `저장 위치 ${places.findIndex((p) => p.id === place) + 1} 공용 저장소` : "공용 저장소";
}

// The saved settings that can be tested. Empty ones are left out.
function settings(job: JobView): { text: string; use: CheckUse; value: string; place?: string; depot?: string; sub?: string }[] {
  const all: [text: string, use: CheckUse, value: string | undefined, place?: string][] = isHeld(job.type) ? [
    [TYPE_NAME[job.type], "remote", job.draft ? "" : JSON.stringify([job.via, job.container, job.host, job.port, job.keyFile, job.remotePath, job.source, job.user, job.hasPassword, job.dbPort, job.instance, job.tools, job.extras])],
    ["서비스 이름", "service", isBuilder(job.type) && !isAway(job) ? job.service : ""],
  ] : job.type === "forgejo" || job.type === "gitlab" ? [
    ["서버 연결", "remote", job.draft ? "" : `${job.via} ${job.container} ${job.host} ${job.port} ${job.keyFile} ${job.remotePath} ${job.service}`],
  ] : job.type === "svn" ? [
    [`${exe("svnadmin", job)} 위치`, "svnadmin", job.program],
    ["SVN 저장소 폴더", "svn", job.source],
    ["서비스 이름", "service", job.service],
  ] : job.type === "folder" ? [
    ["원본 폴더", "folder", job.source],
  ] : job.type === "perforce" ? [
    ["서버 주소", "address", job.address],
    [`${exe("p4d", job)} 위치`, "p4d", job.method === "checkpoint" ? job.program : ""],
    ["서버 데이터 폴더", "perforce", job.source],
    ["서비스 이름", "service", job.service],
  ] : [
    ["실행 파일 위치", "program", job.program],
    ["Gitea 폴더", "gitea", job.source],
    ...alsoOf(job).map((at): [string, CheckUse, string] => ["추가한 폴더", "folder", at]),
    ["설정 파일 위치", "file", job.configFile],
    ["서비스 이름", "service", job.service],
    ["상태 확인 주소", "health", job.healthUrl],
  ];
  all.push(...(needsTemp(job) ? [["중간 저장 폴더", "save", job.tempDir]] as typeof all : []));
  const places = ordinaryOf(job);
  const many = places.length > 1;
  all.push(...places.flatMap(({ id, dest, drive, depot, placeOff }, i) => depot || placeOff ? [] : (drive?.s3
    ? [[`${cloudName(drive)} 연결`, "s3", drive.hasSecret ? JSON.stringify(drive.s3) : ""]] : drive
    ? [["클라이언트 ID와 보안 비밀", "client", drive.clientId], ["구글 드라이브 저장 URL", "drive", drive.folder]]
    : [["백업 파일 폴더", "save", dest]]).map(([text, use, value]): (typeof all)[number] => [many ? `저장 위치 ${i + 1} ${text}` : text!, use as CheckUse, value, id])));
  return [
    ...all.flatMap(([text, use, value, place]) => (value ? [{ text, use, value, place }] : [])),
    ...places.flatMap(({ id, dest, drive, depot, placeOff }) => !placeOff && depot?.id && depot.sub ? [{ text: storeLabel(job, id), place: id, depot: depot.id, sub: depot.sub, use: (drive?.s3 ? "s3" : drive ? "drive" : "save") as CheckUse, value: drive?.folder ?? dest }] : []),
  ];
}

const AGAIN = 10_000;
const STAYS = 250; // ms a card has to be in the page: not for those that are only scrolled past
const CUT = "PC와 연결이 끊김"; // what another PC that cannot be reached is answered for

// The settings of each backup that were tested last, whether its card is in the page or not.
const asked = new Map<string, string>();
const reported = new Set<string>(); // include previous reports so the next check can clear them
type Tell = (checked: Record<string, Checked>) => void;
const textOf = (job: JobView) => JSON.stringify([settings(job), placesOf(job).map((p) => p.drive?.connection ?? null)]);
async function test(id: string, now: string, onChecked: Tell, onAgain?: () => void) {
  asked.set(id, now);
  const [list] = JSON.parse(now) as [ReturnType<typeof settings>];
  const had = reported.has(id);
  const stores: Record<string, StoreAnswer> = {};
  const unreadable: string[] = [];
  const tell = (problems: string[]) => {
    const hasStores = Object.keys(stores).length > 0;
    if (problems.length || hasStores) reported.add(id); else reported.delete(id);
    if (had || problems.length || hasStores) onChecked({ [id]: { of: now, problems, unreadable, stores } });
  };
  if (!list.length) return tell([]);
  if (had && !list.some((q) => q.depot)) onChecked({ [id]: { of: now, problems: null } });
  const found = await Promise.all(list.map(async ({ text, use, value, place, depot, sub }) => {
    const order = nextCheck();
    const answer = await check({ value, use, job: id, place, depot, sub, room: !!depot, clientId: use === "client" ? value : undefined });
    const { good, text: said } = answer;
    if (depot && place && sub) {
      stores[place] = { ...answer, order, depot, sub, label: text, drive: use === "drive" };
      return said === CUT ? [text + ": " + said] : [];
    }
    if (answer.temporary && said !== CUT) return [];
    if (!good && use === "drive" && place) unreadable.push(place);
    return good ? [] : [`${text}: ${said}`];
  }));
  if (asked.get(id) !== now) return;
  const wrong = found.flat(), cut = wrong.some((one) => one.endsWith(CUT));
  tell(wrong.filter((one) => !one.endsWith(CUT))); // that says nothing about the settings
  if (cut) pollAfter(() => { if (asked.get(id) === now) { asked.delete(id); onAgain?.(); } }, AGAIN);
}

// Tests the saved settings once when the card comes into the page, and again only when they change. Waits for a running backup, which keeps the server off, and for a PC that is away.
export function Checkup({ job, busy, onChecked }: { job: JobView; busy: boolean; onChecked: Tell }) {
  const now = textOf(job);
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (busy || asked.get(job.id) === now) return;
    const timer = pollAfter(() => { if (asked.get(job.id) !== now) void test(job.id, now, onChecked, () => setRound((n) => n + 1)); }, STAYS);
    return timer;
  }, [now, busy, round, job.id, onChecked]);
  return null;
}

// The same for those whose cards are not in the page, a few at a time, so that neither the page nor the program has to do all of them at once.
const TOGETHER = 4, WORK = 6, REST = 40; // tests; ms before the page gets its turn; ms between two of them
const TOLD = 500; // ms: what was found is told together
export function Checks({ jobs, online, onChecked }: { jobs: JobView[]; online: (job: JobView) => boolean; onChecked: Tell }) {
  useEffect(() => {
    let left = false, at = 0, running = 0, timer: (() => void) | undefined, telling: ReturnType<typeof setTimeout> | undefined;
    let found: Record<string, Checked> = {};
    const tell: Tell = (more) => {
      Object.assign(found, more);
      telling ??= setTimeout(() => { telling = undefined; const all = found; found = {}; onChecked(all); }, TOLD);
    };
    const go = () => {
      timer = undefined;
      for (const until = performance.now() + WORK; !left && running < TOGETHER && at < jobs.length; at++) {
        if (performance.now() > until) return void (timer = pollAfter(go, 0));
        const job = jobs[at];
        if (job.status === "running" || job.status === "queued" || !online(job)) continue;
        const now = textOf(job);
        if (asked.get(job.id) === now) continue;
        running++;
        void test(job.id, now, (its) => { if (its[job.id].problems) tell(its); }).finally(() => setTimeout(() => { running--; if (!left) timer ??= pollAfter(go, 0); }, REST));
      }
    };
    timer = pollAfter(go, TOLD); // the cards in the page come first
    return () => { left = true; timer?.(); };
  }, [jobs, online, onChecked]);
  return null;
}

export function Faults({ problems, onOpen }: { problems: string[]; onOpen?: () => void }) {
  return (
    <div className={styles.faults} role="status">
      <div>
        <b>잘못된 설정 {problems.length}개</b>
        <ul>{problems.map((p) => <li key={p}>{p}</li>)}</ul>
      </div>
      {onOpen && <button type="button" onClick={onOpen}>설정 고치기</button>}
    </div>
  );
}

// Instead of the log, while there is nothing to log yet: how many settings are still empty. Which ones they are, the form shows.
// How many settings are still empty, and which.
export function Needs({ job }: { job: JobView }) {
  const left = missing(job);
  if (job.wrong?.length) return <span className={styles.failed}>{`잘못된 설정 ${job.wrong.length}개`} <span className={styles.needs}>({job.wrong.map((one, i) => <Fragment key={one}>{i > 0 && ", "}{one}</Fragment>)})</span></span>;
  if (!left.length) return "설정 다시 저장 필요";
  return <>{`백업에 필요한 설정 ${left.length}개`} <span className={styles.needs}>({left.map((name, i) => <Fragment key={name}>{i > 0 && ", "}{name}</Fragment>)})</span></>;
}

// A press anywhere on it opens the settings.
export function Todo({ job, onOpen }: { job: JobView; onOpen?: () => void }) {
  return missing(job).length > 0 && <section className={`${styles.log} ${styles.slab} ${styles.todo}`}><h3>{onOpen ? <button type="button" title="설정 열기" onClick={onOpen}><Needs job={job} /></button> : <Needs job={job} />}</h3></section>;
}
