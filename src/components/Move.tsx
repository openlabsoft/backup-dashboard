import { buttonState, explain, missing } from "./explain";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { only, type Place, placesOf, titleOf } from "@/lib/places";
import { cloudName } from "@/lib/steps";
import type { JobView } from "@/lib/types";
import { placeAccount } from "./accounts";
import { ask } from "./ask";
import styles from "./Backups.module.css";
import { Going } from "./Copies";
import { useDepots } from "./depots";
import { ExploreAt } from "./Explore";
import { filledOf, pathOf, wholeOf } from "./folder-names";
import { Keep, Live } from "./keep";
import { nameOf } from "./kinds";
import { Road } from "./Lies";
import Mark from "./Mark";
import { visit, visited } from "./me";
import look from "./Move.module.css";
import PathCopy from "./PathCopy";
import Popup from "./Popup";
import { Choice, Either, FolderError, Give, Joined, useEndFolder, Whose } from "./Shared";
import { PlaceFields } from "./Storage";
import { storeOf } from "./stores";
import { valuesIn } from "./values";

const HOW = [
  ["move", "옮기기"],
  ["copy", "복사"],
  ["leave", "안 옮기기"],
] as const;
type How = (typeof HOW)[number][0];

// What is asked of the half that is seen.
export function asked(form: HTMLFormElement, box: HTMLElement) {
  const all = valuesIn(form, box);
  const unseen = all.share === "yes" ? /^(storage|dest|upload|splitGb|client|drive|s3)/ : all.storage === "folder" ? /^(depot|tail|upload|splitGb|client|drive|s3)/ : /^(depot|tail|dest)/;
  return Object.fromEntries(Object.entries(all).filter(([name]) => !unseen.test(name)));
}

// Another place for one of a backup, with the same fields as in its settings, and what becomes of the backups that are there.
export default function Move({ job, place, onClose }: { job: JobView; place: Place; onClose: () => void }) {
  const its = only(job, place), depots = useDepots(job.pc);
  const [how, setHow] = useState<How>("move");
  const [said, setSaid] = useState<{ text: string; good: boolean } | null>(null);
  const [wrong, setWrong] = useState<{ id: string; why: string }>();
  const [busy, setBusy] = useState(false);
  const [share, setShare] = useState(!!place.depot);
  const [id, setId] = useState(place.depot?.id ?? "");
  const [store, setStore] = useState<string>(storeOf(its));
  const [there, setThere] = useState("");
  const form = useRef<HTMLFormElement>(null), box = useRef<HTMLElement>(null);
  const tail = useEndFolder(its, id, place.depot);
  const depot = depots.find((d) => d.id === id);
  const cloud = !!place.drive || (share ? !!depot?.drive : store !== "folder"); // nothing is carried to or from one
  const files: How = cloud ? "leave" : how;
  const under = !!job.copying && !job.copying.ended;
  const lender = [...placesOf(job).filter((p) => p.id !== place.id), ...depots].map((p) => p.drive).find((d) => d?.hasSecret && !d.s3);
  // The folders to choose from are those of the PC that the backup is on.
  useEffect(() => { const before = visited(); visit(job.pc); return () => visit(before); }, [job.pc]);
  // What was asked when it became the place it is now: then there is nothing to change.
  const where = JSON.stringify([place.dest, place.drive?.s3?.kind, place.drive?.folder, place.depot]), before = useRef("");
  const [same, setSame] = useState(true);
  const survey = useEffectEvent(() => { if (form.current && box.current) setSame(JSON.stringify(asked(form.current, box.current)) === before.current); });
  useEffect(() => { before.current = JSON.stringify(asked(form.current!, box.current!)); survey(); }, [where]);
  useEffect(() => {
    const at = form.current!;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const soon = () => { clearTimeout(timer); timer = setTimeout(() => survey()); };
    for (const what of ["input", "change", "click"]) at.addEventListener(what, soon);
    const watcher = new MutationObserver(soon);
    watcher.observe(at, { childList: true, subtree: true, attributeFilter: ["value", "disabled"] });
    return () => { clearTimeout(timer); watcher.disconnect(); for (const what of ["input", "change", "click"]) at.removeEventListener(what, soon); };
  }, []);

  // Done without a fault, the window closes and the card shows the new place. It stays for what went wrong, and for a cloud that has to be signed in to first.
  const began = useRef<{ files: How; where: string; ended?: string }>(undefined);
  useEffect(() => {
    const now = job.copying?.kind === "move" ? job.copying : undefined, was = began.current;
    if (now && !now.ended) { began.current = { files: "move", where }; return; }
    if (!was) return;
    if (was.files === "leave") {
      if (where === was.where) return;
      began.current = undefined;
      const { drive } = place;
      if (!drive || drive.connection === "ok") onClose();
    } else if (now?.ended && now.ended.at !== was.ended) {
      began.current = undefined;
      if (now.ended.good && now.ended.text.endsWith("저장 위치 변경 완료")) onClose();
    }
  });

  async function go(e: React.FormEvent) {
    e.preventDefault();
    if (busy || under) return;
    const now = asked(form.current!, box.current!), blank = share ? !id && "depot" : store === "folder" && !String(now.dest ?? "").trim() && "dest";
    if (blank) return missing(box.current!.querySelector<HTMLInputElement>(`[name=${blank}]`));
    if (JSON.stringify(now) === before.current) return explain(((e.nativeEvent as SubmitEvent).submitter ?? form.current!) as HTMLElement, "지금 저장 위치와 같음");
    setBusy(true);
    setSaid(null);
    setWrong(undefined);
    const was = { files, where, ended: job.copying?.ended?.at };
    try {
      await ask(`/api/jobs/${job.id}/place`, "POST", { ...now, place: place.id, files });
      if (!box.current) return; // closed meanwhile
      if (files === "leave" && (share || store === "folder")) return onClose();
      began.current ??= was;
      setSaid({ text: files === "leave" ? "저장 위치 변경 완료" : "시작", good: true });
      for (const secret of box.current?.querySelectorAll<HTMLInputElement>("[name=clientSecret], [name=s3SecretKey]") ?? []) secret.value = ""; // saved, and never shown again
      if (files === "leave") before.current = JSON.stringify(asked(form.current!, box.current));
    } catch (e) {
      const { message } = e as Error, end = /^끝 폴더:([^:]+):(.+)$/.exec(message);
      if (end) setWrong({ id: end[1], why: end[2] });
      else setSaid({ text: message, good: false });
    }
    setBusy(false);
  }
  // A cloud is connected, and a place becomes a store for all, as it is saved. Nothing goes to another place without the button for that.
  const keep = async () => { if (JSON.stringify(asked(form.current!, box.current!)) !== before.current) throw new Error("위치 변경 후 가능"); };
  const touched = () => { setSaid(null); setWrong(undefined); };
  const path = pathOf(filledOf(place), place.drive?.way), title = titleOf(job, place.id);
  return (
    <Popup wide title={`${nameOf(job)} 저장 위치 변경`} sign="folder" onClose={onClose}>
      <form ref={form} noValidate onSubmit={go} onChange={touched} onKeyDown={(e) => { if (e.key === "Enter" && e.target instanceof HTMLInputElement && e.target.type !== "radio") e.preventDefault(); }}>
        <dl className={look.now}><dt>지금 위치</dt><dd>{path ? <><ExploreAt className={look.see} to={{ pc: job.pc ?? "", job: job.id, place: place.id }}><Mark drive={place.drive} size={18} /><span>{place.drive ? cloudName(place.drive) : "폴더"}</span></ExploreAt><PathCopy job={job} className={look.copies} at={place.drive ? place.drive.folder : place.dest} text={place.drive && !place.drive.s3 && !place.drive.way ? place.drive.folder : wholeOf(path)} drive={place.drive} of={placeAccount(job.id, place.id)} shown={{ place: place.id, folder: place.drive ? undefined : place.dest }}><Road path={path} /></PathCopy></> : <><Mark drive={place.drive} size={18} /><span>{place.drive ? cloudName(place.drive) : "폴더"}</span></>}</dd></dl>
        <FolderError value={wrong}><Keep value={keep}><Live value={job}>
          <fieldset className={styles.lock} disabled={under}>
            <section ref={box} data-storage data-place={place.id} className={styles.extra}>
              <header><h4 data-keep>{title}</h4><Whose share={share} name="share" onShare={(next) => { touched(); setShare(next); }} /></header>
              <div data-box>
                <Either share={share}
                  own={<>
                    <PlaceFields job={its} place={place.id} lender={lender} method={job.method ?? ""} connection={place.drive?.connection} onStore={setStore} />
                    {!place.depot && <Give job={job} called={title} what={{ place: place.id }} onDone={(one, there = "") => { setThere(there); setShare(true); setId(one); }} />}
                  </>}
                  shared={<>
                    <Choice place={place.id} tail={tail} job={its} id={id} name="depot" now={place.depot?.id && place.depot.id === id ? its : undefined} onPick={(one) => { touched(); setThere(""); setId(one); }} />
                    <Joined there={there} />
                  </>} />
              </div>
            </section>
          </fieldset>
        </Live></Keep></FolderError>
        <fieldset className={look.how} disabled={under}>
          <legend>있던 백업 파일</legend>
          {HOW.map(([id, name]) => <label key={id} data-can={!cloud || id === "leave"}><input type="radio" name="how" checked={files === id} onChange={(e) => (cloud ? explain(e.currentTarget, "클라우드는 안 옮기기만 가능") : setHow(id))} /><b>{name}</b></label>)}
        </fieldset>
        <Going job={job} kind="move" said={said}><button className={styles.primary} aria-disabled={same && !under && !busy || undefined} {...buttonState(under && job.copying?.waiting ? "차례 기다림" : (busy || under) && "이동 중", "busy")}>변경</button></Going>
      </form>
    </Popup>
  );
}
