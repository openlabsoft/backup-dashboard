import { useEffect, useLayoutEffect, useRef, useState } from "react";
import styles from "./Tour.module.css";
import { place } from "./Bubble";

// Shows the dashboard to somebody who sees it for the first time: one thing after the other is lit up and told about.
// at: the data-tour of what is lit up; without it the text stands in the middle. press: it can be pressed, which ends the tour; this is the button for that when it is the last one.
type Stop = { at?: string; no?: number; title: string; text: string; press?: string };
export const TOURS = {
  // The only one that comes by itself, once in each browser.
  hello: [
    { at: "guide", title: "도움말", text: "처음 하는 순서와 설정 방법", press: "도움말 보기" },
    { at: "add", title: "백업 추가", text: "폴더나 서버를 선택하면 백업 카드 생성. 설정을 채우면 백업 준비 완료", press: "백업 추가하기" },
  ],
  // The other two are asked for in the popup of the guide.
  start: [
    { title: "백업 대시보드 안내", text: "주요 기능 안내. 약 1분" },
    { at: "add", title: "백업 추가 버튼", text: "백업할 대상 선택. 퍼포스, Gitea, SVN 같은 서버와 일반 폴더 지원" },
    { at: "prefs", title: "대시보드 설정", text: "PC를 켤 때 자동 시작, 백업 실패 알림 설정" },
    { at: "guide", title: "도움말과 안내", text: "도움말 보기, 이 안내 다시 보기" },
  ],
  card: [
    { at: "settings", no: 1, title: "설정 입력", text: "백업할 대상과 저장할 위치. 칸 옆의 테스트로 값 확인" },
    { at: "try", no: 2, title: "백업 테스트", text: "저장 없이 모든 단계의 동작만 확인. 서버도 끄지 않음" },
    { at: "run", no: 3, title: "지금 백업", text: "바로 백업. 정한 시각에는 자동 백업" },
    { at: "steps", title: "백업 진행 순서", text: "백업은 이 순서대로 진행. 칸을 누르면 설명 표시" },
    { at: "queue", title: "백업 일정", text: "앞으로 할 백업의 날짜와 시각. 실패한 것은 빨간색" },
  ],
} satisfies Record<string, Stop[]>;
export type TourName = keyof typeof TOURS;

const SEEN = "backup-tour-";
export const seen = (name: TourName) => { try { return localStorage.getItem(SEEN + name) === "yes"; } catch { return true; } };
const remember = (name: TourName) => { try { localStorage.setItem(SEEN + name, "yes"); } catch { /* then it comes again next time */ } };

const find = (at?: string) => (at ? [...document.querySelectorAll<HTMLElement>(`[data-tour="${at}"]`)].find((e) => e.offsetParent) : undefined);

export default function Tour({ names, scheduled, onClose }: { names: TourName[]; scheduled: boolean; onClose: () => void }) {
  const [stops] = useState(() => names.flatMap<Stop>((name) => TOURS[name]).filter((stop) => !stop.at || ((scheduled || stop.at !== "queue") && find(stop.at)))); // only what is on the page now
  const [n, go] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const light = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const stop: Stop | undefined = stops[n];

  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal(); }, []);
  useLayoutEffect(() => {
    const target = find(stop?.at);
    target?.scrollIntoView({ block: "center" });
    const settle = () => {
      const box = target?.getBoundingClientRect();
      Object.assign(light.current!.style, box ? { left: `${box.left - 8}px`, top: `${box.top - 8}px`, width: `${box.width + 16}px`, height: `${box.height + 16}px` } : { left: "50%", top: "40%", width: "0", height: "0" });
      place(card.current!, box);
    };
    settle();
    // What it points at can still move, while the page draws itself.
    let frame = 0;
    const schedule = () => {
      if (!frame && !document.hidden) frame = requestAnimationFrame(() => { frame = 0; settle(); });
    };
    const resize = new ResizeObserver(schedule);
    resize.observe(card.current!);
    if (target) {
      resize.observe(target);
      resize.observe(document.body);
    }
    const shifts = PerformanceObserver.supportedEntryTypes.includes("layout-shift") ? new PerformanceObserver(schedule) : null;
    shifts?.observe({ type: "layout-shift" });
    const events = ["resize", "scroll", "visibilitychange", "transitionend", "animationend"];
    for (const event of events) window.addEventListener(event, schedule, true);
    return () => {
      shifts?.disconnect();
      resize.disconnect();
      for (const event of events) window.removeEventListener(event, schedule, true);
      cancelAnimationFrame(frame);
    };
  }, [stop]);

  const end = () => { names.forEach(remember); onClose(); };
  const press = () => { const target = find(stop?.at); end(); target?.click(); };
  if (!stop) return null;
  const last = n === stops.length - 1;
  return (
    <dialog ref={dialog} className={styles.tour} aria-labelledby="tour-title" onClose={end}>
      <div ref={light} className={`${styles.light} ${stop.press ? styles.press : ""}`} onClick={stop.press ? press : undefined} />
      <div ref={card} className={styles.card} key={n}>
        <b id="tour-title">{stop.no && <span>{stop.no}. </span>}<span>{stop.title}</span></b>
        <p>{stop.text}</p>
        <footer>
          <small>{stops.length > 1 && `${n + 1} / ${stops.length}`}</small>
          {(!last || stop.press) && <button type="button" className={styles.skip} onClick={end}>{stop.press ? "나중에" : "그만 보기"}</button>}
          {n > 0 && <button type="button" onClick={() => go(n - 1)}>이전</button>}
          <button type="button" className={styles.next} autoFocus onClick={() => (!last ? go(n + 1) : stop.press ? press() : end())}>{!last ? "다음" : stop.press ?? "확인"}</button>
        </footer>
      </div>
    </dialog>
  );
}
