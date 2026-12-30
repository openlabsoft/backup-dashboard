import { type RefObject, useEffect } from "react";
import styles from "./Backups.module.css";
import { inUse, unfold } from "./folds";
import { TIME } from "./slide";

const plain = (text: string) => text.replace(/\(.*?\)/g, "").replace(/\s+/g, " ").trim();

// The fields of the form that a problem is about: the one whose name is the longest in it.
export function about(form: HTMLFormElement, problem: string): HTMLElement | undefined {
  const all = [...form.querySelectorAll<HTMLElement>("label, h3, h4")].filter(inUse).map((at) => {
    const first = document.createTreeWalker(at, NodeFilter.SHOW_TEXT).nextNode()?.textContent ?? "";
    return { at, name: plain(first) };
  });
  return all.filter(({ name }) => name.length > 1 && problem.includes(name)).sort((a, b) => b.name.length - a.name.length)[0]?.at;
}
const box = (at: HTMLElement) => at.closest<HTMLElement>(`.${styles.field}`) ?? (at.matches("label") ? at : at.parentElement!);

// What is wrong in the saved settings, at the top of the form. The fields are marked, and a press goes to one.
export default function Wrong({ form, problems }: { form: RefObject<HTMLFormElement | null>; problems: string[] }) {
  const text = problems.join("\n");
  useEffect(() => {
    const at = form.current!;
    const marked = text.split("\n").flatMap((one) => { const found = about(at, one); return found ? [box(found)] : []; });
    for (const one of marked) { one.dataset.wrong = "yes"; unfold(one); }
    // What is changed is no longer marked.
    const changed = (e: Event) => { (e.target as HTMLElement).closest<HTMLElement>("[data-wrong]")?.removeAttribute("data-wrong"); };
    at.addEventListener("input", changed);
    return () => { at.removeEventListener("input", changed); for (const one of marked) one.removeAttribute("data-wrong"); };
  }, [form, text]);
  const go = (one: string) => {
    const at = about(form.current!, one);
    if (!at) return;
    const show = () => { box(at).scrollIntoView({ block: "center", behavior: "smooth" }); box(at).querySelector<HTMLElement>("input, select, textarea")?.focus({ preventScroll: true }); };
    if (at.offsetParent) return show();
    unfold(at);
    setTimeout(show, TIME * 1.5);
  };
  return (
    <div className={`${styles.faults} ${styles.inform}`} role="status">
      <div>
        <b>잘못된 설정 {problems.length}개</b>
        <ul>{problems.map((one) => <li key={one}><button type="button" onClick={() => go(one)}>{one}</button></li>)}</ul>
      </div>
    </div>
  );
}
