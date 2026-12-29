import type { JobStatus, JobView } from "@/lib/types";
import { bytes, time } from "./format";
import { stepText } from "@/lib/steps";
import { missing } from "./Checkup";
import { TYPE_NAME } from "./JobForm";

// What Tori the acorn fairy does all day: flies about the page, tells about the backups and looks after them like a garden.
// All places are measured on the page, not on the window; x and y are where the feet are.

export type Mood = "idle" | "work" | "party" | "worry" | "sleep" | "relief";
export type Tool = "" | "can" | "cloth" | "box" | "pee" | "juggle" | "dance" | "snack" | "heart" | "dig";
export type View = { x: number; y: number; ms: number; left: boolean; mood: Mood; tool: Tool; said: string; under: boolean; spin: number; party: number; shine: { x: number; y: number; w: number; h: number; id: number } | null; bug: { x: number; y: number; ms: number } | null; hidden: boolean };
export type Flower = { id: number; job: string; at: number; kind: number; size: number; wet: number }; // at: 0 to 1 along the bottom of the card

type Script = () => Promise<void>;

const HIDDEN = "tori-hidden";
const GARDEN = "tori-garden";
const PER_CARD = 8;
const NIGHT_IDLE = 60 * 1000; // ms without the mouse before it falls asleep
const DAY_IDLE = 10 * 60 * 1000;
const WIDE = 40, TALL = 94; // px: half its width, and its height
const STOP = Symbol("stop"); // thrown in a script when something else takes over
const TROUBLE: JobStatus[] = ["failed", "retry", "late", "disconnected", "space"];
const TIPS = [
  "+ 백업 추가를 누르면 백업할 것을 고를 수 있어요. 새 카드가 생기면 설정을 채워 주세요.",
  "자동 백업을 켜 두면 정한 시각에 알아서 백업해요. 대신 이 프로그램이 켜져 있어야 해요.",
  "백업 프로세스를 누르면 어떤 순서로 백업하는지 볼 수 있어요.",
  "도토리도 한곳에만 묻어 두면 위험해요. 저장할 위치는 원본과 다른 디스크가 좋아요.",
  "위쪽의 최근 활동을 누르면 지금까지 한 일이 쭉 나와요.",
  "설정이 복잡하면 클로드나 코덱스에 부탁하세요. MCP 연결을 누르면 돼요.",
  "실수로 삭제해도 괜찮아요. 휴지통에서 되살릴 수 있어요.",
];
const CHAT = ["오늘도 정원이 반짝반짝해요!", "심심하면 저를 눌러 보세요.", "흥얼흥얼, 도토리를 모아요.", "꽃이 많이 피었으면 좋겠어요."];

const rand = (from: number, to: number) => from + Math.random() * (to - from);
const pick = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)];
const short = (text: string) => (text.length > 60 ? `${text.slice(0, 59)}…` : text); // the card has all of it
const nameOf = (job: JobView) => job.name || TYPE_NAME[job.type];
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

function load<T>(key: string, other: T): T {
  try { return JSON.parse(localStorage.getItem(key) ?? "") as T; } catch { return other; }
}
function save(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* only for this visit then */ }
}

const KIND = {
  folder: (j: JobView) => (j.method === "sync" ? "폴더를 원본과 똑같게 맞춰 둬요." : j.method === "zip" ? "폴더를 압축 파일 하나로 담아 둬요." : "폴더를 그대로 복사해 둬요."),
  perforce: (j: JobView) => (j.method === "sync" ? "퍼포스 서버 폴더를 원본과 똑같게 맞춰 둬요." : j.method === "zip" ? "퍼포스 서버를 통째로 압축해 둬요." : j.method === "copy" ? "퍼포스 서버 폴더를 그대로 복사해 둬요." : "퍼포스 기록과 파일을 함께 챙겨요."),
  svn: () => "SVN 저장소를 지켜요.",
  gitea: (j: JobView) => (j.method === "sync" ? "Gitea 폴더를 원본과 똑같게 맞춰 둬요." : j.method === "copy" ? "Gitea 폴더를 그대로 챙겨요." : j.method === "zip" ? "Gitea 폴더를 통째로 압축해 둬요." : "Gitea 저장소들을 지켜요."),
  forgejo: () => "Forgejo 저장소들을 지켜요.",
  gitlab: () => "GitLab 저장소와 비밀 키까지 챙겨요.",
};

// Things to say about one backup.
function facts(job: JobView, faults: string[] = []): string[] {
  const name = nameOf(job);
  if (faults.length) return [`${name} 설정에 잘못된 곳이 있어요. ${faults[0]}`, `${name} 설정을 확인하고 다시 저장해 주세요. 잘못된 곳이 ${faults.length}개예요.`];
  const left = job.draft ? missing(job) : [];
  if (left.length) return [`${name}, 아직 채울 설정이 ${left.length}개 있어요. ${left.slice(0, 3).join(", ")}${left.length > 3 ? " 같은 것들이에요." : "만 채우면 돼요!"}`, `여기는 ${name} 자리예요. 설정을 채우면 꽃밭이 될 거예요!`];
  if (job.draft) return [`${name} 카드는 아직 설정 전이에요. 설정을 눌러 빈칸을 채워 주세요.`, `여기는 ${name} 자리예요. 설정을 채우면 꽃밭이 될 거예요!`];
  const all = [`여기는 ${name} 백업이에요. ${KIND[job.type](job)}`, job.lastSuccess ? `${name}, 마지막 백업은 ${time(job.lastSuccess)}에 했어요.` : `${name}, 아직 한 번도 백업한 적이 없어요.`];
  if (job.next) all.push(`${name}, 다음 백업은 ${time(job.next)}에 시작해요.`);
  else if (!job.enabled) all.push(`${name}, 자동 백업이 꺼져 있어요. 켜 두면 제가 시간 맞춰 챙길게요.`);
  if (job.count) all.push(`${name}, 백업을 ${job.count}개 모아 뒀어요.${job.size ? ` 가장 새것은 ${bytes(job.size)}예요.` : ""}`);
  if (TROUBLE.includes(job.status)) {
    const last = job.log[0];
    return [job.stopped && last?.step ? `${name} 백업, ${stepText(last)}에서 멈췄어요. ${short(last.message)}` : `${name} 백업을 봐 주세요. ${short(job.detail) || "제때 하지 못했어요."}`];
  }
  return all;
}

class Tori {
  view: View = { x: 0, y: 0, ms: 0, left: false, mood: "idle", tool: "", said: "", under: false, spin: 0, party: 0, shine: null, bug: null, hidden: load<string>(HIDDEN, "no") === "yes" };
  flowers: Flower[] = load<Flower[]>(GARDEN, []);
  private jobs: JobView[] | null = null;
  private problem = "";
  private faults: Record<string, string[]> = {};
  private listeners = new Set<() => void>();
  private turn = 0; // of the script that may go on
  private busy = false; // with something that must not be broken off
  private awake = false;
  private moved = Date.now();
  private pressed: { el: Element; at: number } | null = null;
  private asked = 0;
  private count = Date.now();
  private before = -1; // what it did last

  subscribe = (tell: () => void) => { this.listeners.add(tell); return () => { this.listeners.delete(tell); }; };
  getView = () => this.view;
  getFlowers = () => this.flowers;
  private set(change: Partial<View>) { this.view = { ...this.view, ...change }; this.listeners.forEach((tell) => tell()); }

  start() {
    this.set({ ...(calm() ? this.home() : { x: scrollX + innerWidth / 2, y: scrollY + 20 }), ms: 0 });
    this.awake = true;
    addEventListener("pointermove", this.move, { passive: true });
    addEventListener("click", this.click);
    // Comes in from the top, to the first card there is.
    this.live(async () => {
      await this.fly(this.middle(), 1300);
      await this.say(this.report(), 6000);
    });
    return () => {
      this.awake = false;
      this.turn++;
      removeEventListener("pointermove", this.move);
      removeEventListener("click", this.click);
    };
  }

  // The list as it is now: what began or ended since the last one is worth a visit.
  see(jobs: JobView[], problem: string) {
    const old = this.jobs;
    const lost = problem && !this.problem;
    this.jobs = jobs;
    this.problem = problem;
    if (!old || !this.awake) return;
    if (lost) return this.live(async () => { this.set({ mood: "worry" }); await this.say(problem, 9000); }, true);
    for (const job of jobs) {
      const before = old.find((j) => j.id === job.id);
      const entry = job.log[0];
      if (before && entry && entry.at !== before.log[0]?.at) return this.news(job, entry);
      if (before && job.status === "running" && before.status !== "running" && !this.busy) return this.live(() => this.carry(job));
    }
  }

  // The saved settings of a backup were tested: what is wrong is worth a visit.
  checked(id: string, problems: string[]) {
    const known = this.faults[id]?.join() === problems.join();
    this.faults[id] = problems;
    if (known || !problems.length || this.busy || !this.awake || this.view.hidden) return;
    this.live(async () => {
      const job = this.jobs?.find((j) => j.id === id);
      if (!job) return;
      await this.fly(this.perch(id));
      this.set({ mood: "worry" });
      await this.say(facts(job, problems)[0], 9000);
    }, true);
  }
  private bad = (job: JobView) => TROUBLE.includes(job.status) || !!this.faults[job.id]?.length;

  private news(job: JobView, entry: JobView["log"][number]) {
    if (entry.cancelled) return this.live();
    this.live(async () => {
      await this.fly(this.perch(job.id), 700);
      if (entry.ok) {
        this.set({ mood: "party", party: ++this.count });
        this.plant(job.id, this.free(job.id), true);
        await this.say(`${nameOf(job)} 백업 끝! 도토리 하나 잘 묻어 뒀어요.`, 5500);
      } else {
        this.set({ mood: "worry" });
        await this.say(`${nameOf(job)} 백업, ${entry.step ? `${stepText(entry)}에서 멈췄어요. ` : "실패했어요. "}${short(entry.message)}`, 10000);
      }
    }, true);
  }

  // Pressed itself: how things are, or a hint, in turn.
  poke = () => {
    const text = this.asked % 2 ? TIPS[((this.asked - 1) / 2) % TIPS.length] : this.report();
    this.asked++;
    this.live(async () => { this.set({ spin: ++this.count }); await this.say(text, 8000); }, true);
  };

  // Something on a card was pressed that cannot be done yet: shows the button that comes first.
  hint(button: Element | null) {
    if (this.view.hidden || !button) return;
    this.live(async () => {
      const r = button.getBoundingClientRect();
      await this.fly({ x: scrollX + r.left + r.width / 2, y: scrollY + r.bottom + 100 }, 600, true);
      this.set({ spin: ++this.count, under: true, said: "여기 설정부터 눌러 주세요!" });
      await this.wait(6500);
    }, true);
  }

  hide = (hidden: boolean) => {
    save(HIDDEN, hidden ? "yes" : "no");
    this.set({ hidden, said: "" });
    if (hidden) this.turn++;
    else { this.set({ ...this.home(), ms: 0 }); this.live(async () => { await this.fly(this.middle(), 1100); await this.say("다시 불러 줘서 고마워요!", 4000); }, true); }
  };

  // ---- the life of a fairy

  private async live(first?: Script, busy = false) {
    const turn = ++this.turn;
    this.set({ mood: "idle", tool: "", said: "", under: false, shine: null, bug: null });
    let next = first;
    while (this.awake && !this.view.hidden && turn === this.turn) {
      this.busy = !!next && busy;
      try {
        await (next ?? this.choose())();
        this.busy = false;
        this.set({ mood: "idle", tool: "", said: "", under: false, shine: null, bug: null });
        await this.wait(rand(700, 2000));
      } catch (e) {
        if (e !== STOP) { console.error(e); await new Promise((done) => setTimeout(done, 5000)); }
      }
      next = undefined;
    }
  }

  private async wait(ms: number) {
    const turn = this.turn;
    await new Promise((done) => setTimeout(done, ms));
    if (turn !== this.turn || !this.awake) throw STOP;
  }

  private choose(): Script {
    const form = document.activeElement?.closest("main form");
    if (calm() || form) return () => this.rest();
    if (document.hidden || document.querySelector("dialog[open]")) return () => this.wait(900);
    const running = this.jobs?.find((j) => j.status === "running");
    if (running) return () => this.carry(running);
    const idle = Date.now() - this.moved, hour = new Date().getHours();
    if (idle > (hour >= 23 || hour < 6 ? NIGHT_IDLE : DAY_IDLE)) return () => this.sleep();
    const seen = (this.jobs ?? []).filter((j) => this.onScreen(j.id));
    if (!seen.length) return pick([() => this.roam(), () => this.roam(), () => this.trick(), () => this.say(this.report(), 7000)]);
    const job = pick(seen);
    const trouble = seen.find(this.bad);
    if (trouble && Math.random() < 0.4) return () => this.tell(trouble);
    // How often each comes; never the same twice in a row.
    const acts: [number, Script][] = [
      [4, () => this.tell(job)], [3, () => this.water(job)], [2, () => this.wipe(job)], [1, () => this.pee(job)], [2, () => this.smell(job)], [2, () => this.bury(job)],
      [2, () => this.butterfly()], [2, () => this.juggle()], [1, () => this.dance()], [1, () => this.snack()], [1, () => this.greet()], [3, () => this.roam()], [1, () => this.trick()],
    ];
    const bag = acts.flatMap(([often], n) => (n === this.before ? [] : Array<number>(often).fill(n)));
    this.before = pick(bag);
    return acts[this.before][1];
  }

  // Out of the way, while something is typed or read.
  private async rest() {
    const home = this.home();
    if (Math.hypot(home.x - this.view.x, home.y - this.view.y) > 30) await this.fly(home);
    await this.wait(900);
  }

  private async sleep() {
    await this.fly(this.middle(), 2200);
    this.set({ mood: "sleep" });
    const since = this.moved;
    while (since === this.moved && !this.jobs?.some((j) => j.status === "running")) await this.wait(1000);
    this.set({ mood: "idle" });
    await this.say("앗, 깜빡 졸았어요!", 2500);
  }

  private async roam() {
    const title = document.querySelector("main h1")?.getBoundingClientRect();
    for (let i = 0; i < 2 + Math.random() * 2; i++) {
      const job = pick((this.jobs ?? []).filter((j) => this.onScreen(j.id)));
      const spots: ({ x: number; y: number } | null)[] = [{ x: rand(this.span().from, this.span().to), y: scrollY + rand(140, innerHeight - 40) }];
      if (title && title.bottom > 0) spots.push({ x: scrollX + title.right + rand(20, 260), y: scrollY + title.bottom + 34 });
      if (job) spots.push(this.perch(job.id));
      await this.fly(pick(spots));
      await this.wait(rand(300, 1100));
    }
    if (Math.random() < 0.35) await this.say(pick(CHAT), 3200);
  }

  private async trick() {
    this.set({ spin: ++this.count });
    await this.wait(1000);
    await this.fly({ x: this.view.x + (this.view.x > scrollX + innerWidth / 2 ? -150 : 150), y: this.view.y }, 700);
    this.set({ spin: ++this.count });
    await this.wait(1100);
  }

  private async tell(job: JobView) {
    await this.fly(this.perch(job.id));
    if (this.bad(job)) this.set({ mood: "worry" });
    await this.say(pick(facts(job, this.faults[job.id])), 6500);
  }

  private async water(job: JobView) {
    const mine = this.flowers.filter((f) => f.job === job.id);
    const old = mine.length && (mine.length >= PER_CARD || Math.random() < 0.4) ? pick(mine) : undefined;
    const at = old?.at ?? this.free(job.id);
    const spot = this.ground(job.id, at);
    if (!spot) return;
    await this.fly({ x: spot.x + 46, y: spot.y - 26 });
    this.set({ tool: "can", left: false });
    await this.wait(1500);
    if (old) this.bloom(old.id); else this.plant(job.id, at);
    await this.wait(900);
    this.set({ tool: "" });
    if (Math.random() < 0.5) await this.say(pick(["무럭무럭 자라라!", "물 많이 먹고 쑥쑥 커요.", `${nameOf(job)} 정원도 예쁘게 가꿔야죠.`]), 2600);
  }

  // Acorns round and round over its hands.
  private async juggle(ms = 3600) {
    this.set({ tool: "juggle", said: pick(["빙글빙글, 도토리 돌리기!", "떨어뜨리면 안 돼요, 안 돼!", "하나, 둘, 셋, 빙글!"]) });
    await this.wait(ms);
    if (Math.random() < 0.25) { this.set({ tool: "", said: "앗, 떨어뜨렸다!", spin: ++this.count }); await this.wait(1400); }
    this.set({ tool: "", said: "" });
  }

  private async dance() {
    this.set({ tool: "dance", said: pick(["랄랄라~ 정원사의 춤!", "흔들흔들, 신난다!"]) });
    await this.wait(4200);
    this.set({ tool: "", said: "" });
  }

  private async snack() {
    this.set({ tool: "snack", said: "냠냠, 간식 시간이에요." });
    await this.wait(3200);
    this.set({ tool: "", said: "아, 배부르다!" });
    await this.wait(1500);
  }

  private async greet() {
    const hour = new Date().getHours();
    this.set({ mood: "party" });
    await this.say(hour < 6 ? "아직 안 주무세요? 백업은 제가 볼게요." : hour < 11 ? "좋은 아침이에요!" : hour < 14 ? "점심은 드셨어요?" : hour < 18 ? "오후도 힘내세요!" : "오늘도 고생 많으셨어요!", 3600);
  }

  private async smell(job: JobView) {
    const flower = pick(this.flowers.filter((f) => f.job === job.id));
    const spot = flower && this.ground(job.id, flower.at);
    if (!spot) return this.water(job);
    await this.fly({ x: spot.x + 34, y: spot.y + 2 });
    this.set({ tool: "heart", mood: "relief", left: false });
    await this.say(pick(["킁킁, 향기 좋다!", "예쁘게 피었네요.", "이 꽃이 제일 좋아요."]), 3000);
  }

  private async bury(job: JobView) {
    const at = this.free(job.id);
    const spot = this.ground(job.id, at);
    if (!spot) return;
    await this.fly({ x: spot.x + 26, y: spot.y + 2 });
    this.set({ tool: "dig", said: "여기에 도토리를 묻어 둬야지." });
    await this.wait(2200);
    this.set({ tool: "", said: "" });
    this.plant(job.id, at);
    await this.wait(900);
  }

  // A butterfly comes by and has to be followed.
  private async butterfly() {
    const { from: west, to: east } = this.span();
    const away = () => ({ x: rand(west + 20, east - 40), y: scrollY + rand(130, innerHeight - 110) });
    const from = { x: Math.random() < 0.5 ? west - 40 : east, y: scrollY + rand(120, innerHeight - 200) };
    this.set({ bug: { ...from, ms: 0 } });
    await this.wait(60);
    for (let i = 0; i < 4; i++) {
      const to = away();
      this.set({ bug: { ...to, ms: 1500 }, said: i === 0 ? "앗, 나비다!" : i === 2 ? "같이 놀자!" : "" });
      await this.wait(500);
      await this.fly({ x: to.x + 34, y: to.y + 62 }, 1500);
    }
    this.set({ bug: { x: rand(west, east - 40), y: scrollY - 60, ms: 1800 }, said: "잘 가, 또 놀러 와!" });
    await this.wait(1900);
    this.set({ bug: null, said: "" });
  }

  private async pee(job: JobView) {
    const at = this.free(job.id);
    const spot = this.ground(job.id, at);
    if (!spot) return;
    await this.fly({ x: spot.x + 30, y: spot.y + 2 });
    await this.say("두리번두리번...", 1300);
    this.set({ said: "", tool: "pee", mood: "relief", left: false });
    await this.wait(1900);
    this.plant(job.id, at);
    this.set({ tool: "", mood: "idle", said: "앗, 들켰다! 도망가요!" });
    await this.wait(700);
    const { from: west, to: east } = this.span();
    const far = this.view.x > (west + east) / 2 ? west : east;
    await this.fly({ x: far, y: scrollY + rand(160, innerHeight - 60) }, 480);
    await this.say("거름이에요, 거름! 꽃이 피었잖아요.", 3000);
  }

  private async wipe(job: JobView) {
    const r = document.getElementById(job.id)?.getBoundingClientRect();
    if (!r) return;
    const w = 130, x = r.left + rand(60, Math.max(61, r.width - 60 - w));
    await this.rub(new DOMRect(x, Math.min(r.bottom - 70, innerHeight - 90), w, 40));
    if (Math.random() < 0.5) await this.say(pick(["뽀득뽀득! 반짝반짝!", "먼지 한 톨도 안 돼요."]), 2400);
  }

  private async rub(r: DOMRect) {
    const x = scrollX + r.left, y = scrollY + r.top;
    await this.fly({ x: x + r.width / 2, y: y + r.height + 12 }, 800);
    this.set({ tool: "cloth" });
    await this.wait(1500);
    this.set({ tool: "", shine: { x, y, w: r.width, h: r.height, id: ++this.count } });
    await this.wait(900);
  }

  // While a backup runs: boxes from the left end of its bar to the right end, again and again.
  private async carry(job: JobView) {
    if (calm()) return this.say(this.report(), 7000);
    const bar = () => document.querySelector(`[id="${job.id}"] [data-now]`)?.getBoundingClientRect();
    let told = "", trips = 0;
    for (let r = bar(); r; r = bar()) {
      if (r.bottom < 60 || r.top > innerHeight) { await this.rest(); continue; }
      const y = scrollY + r.bottom - 10;
      await this.fly({ x: scrollX + r.left + r.width * 0.45, y }, 1000);
      this.set({ mood: "work", tool: "box" });
      const now = this.jobs?.find((j) => j.id === job.id);
      if (now?.detail && now.detail !== told) { told = now.detail; const said = `영차영차! 지금은 '${told}' 단계예요.`; this.set({ under: this.below(said), said }); }
      await this.fly({ x: scrollX + r.right - 40, y }, 2600);
      await this.wait(400);
      this.set({ tool: "", said: "", under: false });
      if (++trips % 2 === 0 && bar()) { await this.fly({ x: scrollX + r.left + r.width * 0.6, y }, 900); this.set({ under: true }); await this.juggle(4200); }
    }
  }

  // ---- what it can do

  // What has to stay readable: the steps of a backup, how far it is and why it stopped. In places on the page.
  private kept() {
    return [...document.querySelectorAll("[data-keep]")].filter((el) => !el.closest("[inert]")).map((el) => el.getBoundingClientRect()).map((r) => ({ left: scrollX + r.left, right: scrollX + r.right, top: scrollY + r.top, bottom: scrollY + r.bottom }));
  }
  private covers(left: number, right: number, top: number, bottom: number) {
    return this.kept().reduce((all, k) => all + Math.max(0, Math.min(right, k.right) - Math.max(left, k.left)) * Math.max(0, Math.min(bottom, k.bottom) - Math.max(top, k.top)), 0);
  }
  // The place itself, or else the nearest one above or below where it stands in front of none of that.
  private clear(x: number, y: number) {
    const fine = (at: number) => at - scrollY > 60 && at <= scrollY + innerHeight - 4 && !this.covers(x - WIDE, x + WIDE, at - TALL, at);
    if (!this.covers(x - WIDE, x + WIDE, y - TALL, y)) return { x, y };
    const near = this.kept().filter((k) => k.left < x + WIDE && k.right > x - WIDE).flatMap((k) => [k.bottom + TALL + 4, k.top - 4]).filter(fine).sort((a, b) => Math.abs(a - y) - Math.abs(b - y));
    // Nowhere above or below: to the side of the cards, as far as there is one.
    return near.length ? { x, y: near[0] } : { x: this.span().to, y };
  }

  private async fly(to: { x: number; y: number } | null, ms?: number, exactly = false) {
    if (!to) return;
    if (calm()) return;
    const { from, to: end } = this.span();
    const wish = { x: Math.min(end, Math.max(from, to.x)), y: Math.min(document.documentElement.scrollHeight - 6, Math.max(84, to.y)) };
    const { x, y } = exactly ? wish : this.clear(wish.x, wish.y);
    const far = Math.hypot(x - this.view.x, y - this.view.y);
    const took = ms ?? Math.min(2600, 500 + far * 2.4);
    this.set({ x, y, ms: took, left: x < this.view.x });
    await this.wait(took + 60);
  }

  private async say(text: string, ms: number) {
    // The page can have changed under it since it came here.
    if (this.covers(this.view.x - WIDE, this.view.x + WIDE, this.view.y - TALL, this.view.y)) await this.fly(this.view, 500);
    this.set({ said: text, under: this.below(text) });
    await this.wait(ms);
    this.set({ said: "" });
  }

  // Whether what it says goes below it, because above it would hide more of what has to stay readable.
  private below(text: string) {
    const { x, y } = this.view;
    const high = 50 + Math.ceil(text.length / 15) * 22;
    const [left, right] = x > scrollX + innerWidth / 2 ? [x - 235, x + 35] : [x - 35, x + 235];
    if (y + high > scrollY + innerHeight) return false;
    return this.covers(left, right, y - TALL - high, y - TALL) > this.covers(left, right, y, y + high);
  }

  private report() {
    const jobs = this.jobs ?? [];
    if (this.problem) return this.problem;
    const running = jobs.find((j) => j.status === "running");
    if (running) return `${nameOf(running)} 백업하는 중이에요. 지금은 '${running.detail}' 단계예요.`;
    const first = jobs.find(this.bad) ?? jobs.find((j) => j.draft);
    if (first) return facts(first, this.faults[first.id])[0];
    if (!jobs.length) return "아직 등록된 백업이 없어요. + 백업 추가를 눌러 시작해요!";
    const next = jobs.filter((j) => j.next).sort((a, b) => Date.parse(a.next!) - Date.parse(b.next!))[0];
    return next ? `다음은 ${nameOf(next)} 백업이에요. ${time(next.next!)}에 시작해요.` : "자동 백업이 모두 꺼져 있어요. 켜 두면 제가 시간 맞춰 챙길게요.";
  }

  // Where it flies: about the cards, also when the window is much wider than they are.
  private span() {
    const r = document.querySelector("main")?.getBoundingClientRect();
    const wide = document.documentElement.clientWidth;
    return { from: scrollX + Math.max(44, (r?.left ?? 0) - 50), to: scrollX + Math.min(wide - 44, (r?.right ?? wide) + 50) };
  }
  private home() { return { x: this.span().to, y: scrollY + innerHeight - 24 }; }
  // On a card that can be seen, or else in the middle of the window.
  private middle() {
    const job = this.jobs?.find((j) => this.onScreen(j.id));
    return (job && this.perch(job.id)) || { x: scrollX + innerWidth / 2, y: scrollY + innerHeight * 0.6 };
  }
  private onScreen(id: string) { const r = document.getElementById(id)?.getBoundingClientRect(); return !!r && r.bottom > 140 && r.bottom < innerHeight + 10; }
  // The empty part of the line with the log.
  private perch(id: string) {
    const r = document.getElementById(id)?.getBoundingClientRect();
    return r ? { x: scrollX + r.left + r.width * rand(0.42, 0.72), y: scrollY + Math.min(r.bottom - 14, Math.max(r.top + 100, innerHeight - 30)) } : null;
  }
  private ground(id: string, at: number) {
    const r = document.getElementById(id)?.getBoundingClientRect();
    return r ? { x: scrollX + r.left + r.width * at, y: scrollY + r.bottom } : null;
  }
  // A place in the garden that is not taken.
  private free(id: string) {
    const mine = this.flowers.filter((f) => f.job === id);
    let best = 0.5, room = -1;
    for (let i = 0; i < 12; i++) {
      const at = rand(0.06, 0.92), near = Math.min(1, ...mine.map((f) => Math.abs(f.at - at)));
      if (near > room) { best = at; room = near; }
    }
    return best;
  }
  private keep(flowers: Flower[]) { this.flowers = flowers; save(GARDEN, flowers); this.listeners.forEach((tell) => tell()); }
  private plant(job: string, at: number, big = false) {
    const flower: Flower = { id: ++this.count, job, at, kind: Math.floor(Math.random() * 5), size: big ? 1.25 : rand(0.85, 1.05), wet: 0 };
    const mine = this.flowers.filter((f) => f.job === job).slice(1 - PER_CARD);
    this.keep([...this.flowers.filter((f) => f.job !== job), ...mine, flower].slice(-100));
  }
  private bloom(id: number) { this.keep(this.flowers.map((f) => (f.id === id ? { ...f, size: Math.min(1.35, f.size + 0.1), wet: f.wet + 1 } : f))); }

  // A button that was pressed is wiped once the mouse has left it.
  private click = (e: MouseEvent) => {
    const el = (e.target as Element | null)?.closest?.("main button, main [role=switch]");
    if (el) this.pressed = { el, at: Date.now() };
  };
  private move = (e: PointerEvent) => {
    this.moved = Date.now();
    if (!this.pressed) return;
    const { el, at } = this.pressed;
    const r = el.getBoundingClientRect();
    if (!el.isConnected || !r.width || Date.now() - at > 15000) { this.pressed = null; return; }
    if (Math.hypot(Math.max(r.left - e.clientX, 0, e.clientX - r.right), Math.max(r.top - e.clientY, 0, e.clientY - r.bottom)) < 36) return;
    if (this.busy || this.view.hidden || calm() || document.querySelector("dialog[open]") || document.activeElement?.closest("main form") || this.jobs?.some((j) => j.status === "running")) return;
    this.pressed = null;
    this.live(async () => { await this.rub(r); if (Math.random() < 0.4) await this.say("손자국 닦았어요!", 1800); });
  };
}

export const tori = new Tori();
