import { type RefObject, useEffect } from "react";
import type { Note } from "@/lib/types";
import styles from "./Backups.module.css";
import { inUse, unfold } from "./folds";
import { TIME } from "./slide";

const plain = (text: string) => text.replace(/\(.*?\)/g, "").replace(/\s+/g, " ").trim();

// The field of the form that a problem is about: in the place or store that it names, the one whose name is the longest in it.
export function about(form: HTMLFormElement, problem: string): HTMLElement | undefined {
  const part = [...form.querySelectorAll<HTMLElement>("[data-called]:not([data-removing])")].filter((at) => { const name = at.dataset.called!; return problem.startsWith(name + ":") || problem.includes(`"${name}"`) || problem.includes(`저장소: ${name}`); }).sort((a, b) => b.dataset.called!.length - a.dataset.called!.length)[0];
  const all = [...(part ?? form).querySelectorAll<HTMLElement>("label, h3, h4")].filter(inUse).map((at) => {
    const first = document.createTreeWalker(at, NodeFilter.SHOW_TEXT).nextNode()?.textContent ?? "";
    const field = at.matches("[data-temp] h3") && at.closest("[data-temp]")?.querySelector<HTMLInputElement>("input[name=tempDir]");
    return { at: field || at, name: plain(first) };
  });
  const named = all.filter(({ name }) => name.length > 1 && problem.includes(name)).sort((a, b) => b.name.length - a.name.length)[0]?.at;
  return part && named?.tagName !== "LABEL" ? [...part.querySelectorAll<HTMLElement>("[name=storeDepot], [name=storeDest], [name=depot], [name=dest]")].find(inUse) ?? named : named;
}
const box = (at: HTMLElement) => at.closest<HTMLElement>(`.${styles.field}`) ?? (at.matches("label") ? at : at.parentElement!);

export const Caution = () => <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3.6 2.6 20h18.8L12 3.6Z" /><path d="M12 10v4.4M12 17.2v.1" /></svg>;

// What is not right in the settings. The fields are marked, and a press goes to one. problems: the backup does not run until they are put right; notes: only worth knowing; blanks: how many fields still have to be filled in; show: the boxes around the marked ones open, as after saving. The settings start with all of them folded.
export default function Wrong({ form, problems, notes = [], blanks, show }: { form: RefObject<HTMLFormElement | null>; problems: string[]; notes?: Note[]; blanks?: { count: number; stops: boolean }; show: boolean }) {
  const text = problems.join("\n");
  useEffect(() => {
    const at = form.current!;
    const marked = text.split("\n").flatMap((one) => { const found = about(at, one); return found ? [box(found)] : []; });
    for (const one of marked) { one.dataset.wrong = "yes"; if (show) unfold(one); }
    // What is changed is no longer marked.
    const changed = (e: Event) => { (e.target as HTMLElement).closest<HTMLElement>("[data-wrong]")?.removeAttribute("data-wrong"); };
    at.addEventListener("input", changed);
    return () => { at.removeEventListener("input", changed); for (const one of marked) one.removeAttribute("data-wrong"); };
  }, [form, text, show]);
  const goTo = (at?: HTMLElement | null) => {
    if (!at) return;
    const show = () => { box(at).scrollIntoView({ block: "center", behavior: "smooth" }); box(at).querySelector<HTMLElement>("input, select, textarea")?.focus({ preventScroll: true }); };
    if (at.offsetParent) return show();
    unfold(at);
    setTimeout(show, TIME * 1.5);
  };
  const list = (all: Note[]) => <ul>{all.map(({ text: one, bad }) => <li key={one} data-bad={bad}><button type="button" onClick={() => goTo(about(form.current!, one))}>{one}</button></li>)}</ul>;
  const missing = blanks && blanks.count > 0 && <ul><li><button type="button" onClick={() => goTo(form.current!.querySelector<HTMLElement>('[data-blank="field"]'))}>{`입력 필요 ${blanks.count}곳`}</button></li></ul>;
  return (
    <div className={styles.caution} role="status">
      <Caution />
      <div>
        {(problems.length > 0 || (missing && blanks.stops)) && <section>
          <b>백업하려면 고칠 설정</b>
          {list(problems.map((text) => ({ text })))}
          {blanks?.stops && missing}
        </section>}
        {(notes.length > 0 || (missing && !blanks.stops)) && <section>
          <b>확인할 설정</b>
          {list(notes)}
          {!blanks?.stops && missing}
        </section>}
      </div>
    </div>
  );
}
