import { useEffect, useLayoutEffect, useRef, useState } from "react";
import styles from "./Tour.module.css";
import { place } from "./Bubble";

// Shows the dashboard to somebody who sees it for the first time: one thing after the other is lit up and told about.
// at: the data-tour of what is lit up; without it the text stands in the middle. press: it can be pressed, which ends the tour; this is the button for that when it is the last one.
type Stop = { at?: string; no?: number; title: string; text: string; press?: string };
export const TOURS = {
  // The only one that comes by itself, once in each browser.
  hello: [
    { at: "guide", title: "사용법을 확인하세요", text: "여기를 누르면 처음 하는 순서와 설정하는 법이 나옵니다.", press: "사용법 보기" },
    { at: "add", title: "여기서 백업을 추가하세요", text: "폴더든 서버든 백업할 것을 고르면 카드가 생깁니다. 그다음 설정만 채우면 됩니다.", press: "백업 추가하기" },
  ],
  // The other two are asked for in the popup of the guide.
  start: [
    { title: "백업 대시보드에 오신 것을 환영합니다", text: "어디를 누르면 되는지 잠깐 보여 드릴게요. 1분이면 됩니다." },
    { at: "add", title: "여기서 시작합니다", text: "백업 추가를 누르고 백업할 것을 고르세요. 퍼포스, Gitea, SVN 같은 서버나 일반 폴더를 고를 수 있습니다." },
    { at: "prefs", title: "대시보드 설정", text: "PC를 켤 때 저절로 켜지게 하고, 백업이 실패하면 폰으로 알려 주게 할 수 있습니다." },
    { at: "guide", title: "막히면 여기를 누르세요", text: "사용법이 적혀 있고, 이 안내도 다시 볼 수 있습니다." },
  ],
  card: [
    { at: "settings", no: 1, title: "설정을 채웁니다", text: "무엇을 어디에 저장할지 적으세요. 칸 옆의 테스트를 누르면 맞게 적었는지 바로 알려 줍니다." },
    { at: "try", no: 2, title: "시험 백업을 해 봅니다", text: "저장하지 않고 모든 단계가 되는지만 봅니다. 서버도 끄지 않습니다." },
    { at: "run", no: 3, title: "백업합니다", text: "지금 백업을 누르거나, 정한 시각에 저절로 되게 두세요." },
    { at: "steps", title: "어디까지 했는지 보입니다", text: "백업은 이 순서대로 합니다. 칸을 누르면 무엇을 하는지 나옵니다." },
    { at: "queue", title: "백업 큐", text: "앞으로 언제 무엇을 백업하는지 보입니다. 실패한 것은 빨갛게 나옵니다." },
  ],
} satisfies Record<string, Stop[]>;
export type TourName = keyof typeof TOURS;

const SEEN = "backup-tour-";
export const seen = (name: TourName) => { try { return localStorage.getItem(SEEN + name) === "yes"; } catch { return true; } };
const remember = (name: TourName) => { try { localStorage.setItem(SEEN + name, "yes"); } catch { /* then it comes again next time */ } };

const find = (at?: string) => (at ? [...document.querySelectorAll<HTMLElement>(`[data-tour="${at}"]`)].find((e) => e.offsetParent) : undefined);

export default function Tour({ names, onClose }: { names: TourName[]; onClose: () => void }) {
  const [stops] = useState(() => names.flatMap<Stop>((name) => TOURS[name]).filter((stop) => !stop.at || find(stop.at))); // only what is on the page now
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
    const timer = setInterval(settle, 200);
    window.addEventListener("resize", settle);
    return () => { clearInterval(timer); window.removeEventListener("resize", settle); };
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
          <button type="button" className={styles.next} autoFocus onClick={() => (!last ? go(n + 1) : stop.press ? press() : end())}>{!last ? "다음" : stop.press ?? "알겠어요"}</button>
        </footer>
      </div>
    </dialog>
  );
}
