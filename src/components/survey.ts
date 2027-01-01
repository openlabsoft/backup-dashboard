import { createContext } from "react";
import { storeSub } from "@/lib/places";
import { isBuilder, isHeld } from "@/lib/held";
import type { DepotView, Job, JobType, JobView } from "@/lib/types";
import { join } from "./depots";
import { inUse } from "./folds";

// What the settings form looks for in what is typed, before anything is saved.

export const MADE = "folders-made"; // told to the form once it is saved: what was not there can be there now

// The folders of copy stores that lie in the folders of the backup itself, by the ids of the stores. The program refuses them too.
export const Crossings = createContext<Record<string, string>>({});
type Row = Record<string, unknown>;
const text = (value: unknown) => String(value ?? "").trim().replace(/^"|"$/g, "");
export const crossing = (at: string) => `겹치는 폴더: ${at}`;
export function crossings(values: Row, job: Job, depots: DepotView[]): Record<string, string> {
  const { pc } = job as JobView;
  const key = (at: string) => { const one = at.replace(/[\\/]+/g, "/").replace(/\/+$/, "") + "/"; return /^([a-z]:|\/\/)/i.test(one) || at.startsWith("\\\\") ? one.toLowerCase() : one; };
  const shared = (id: unknown, tail: unknown) => { const depot = depots.find((d) => d.id === id); return depot?.dest && !depot.drive ? join(depot.dest, text(tail), pc) : ""; };
  const place = (one: Row) => (one.share === "yes" ? shared(one.depot, one.tail) : one.storage === "folder" ? text(one.dest) : "");
  const own = [text(values.source), ...text(values.also).split("\n").map(text), text(values.tempDir), ...[values, ...(values.more as Row[])].map(place)].filter((at) => /[\\/]/.test(at)).map(key);
  const found: Record<string, string> = {};
  for (const one of (values.stores ?? []) as Row[]) {
    const dest = one.share !== "yes" && !one.cloud ? text(one.dest) : "";
    const at = one.share === "yes" ? shared(one.depot, one.tail) : /[\\/]/.test(dest) ? join(dest, storeSub(job, { id: "", name: "", dest, ...(one.tailMode === "manual" && { tail: { sub: text(one.tail) } }) }), pc) : "";
    if (at && own.some((mine) => key(at).startsWith(mine) || mine.startsWith(key(at)))) found[String(one.id)] = at;
  }
  return found;
}

const NEEDED = ["source", "prefix", "address", "program", "configFile", "healthUrl", "time", "days", "keep", "retryMinutes", "goneDays", "drillTime", "drillDays", "depot", "storeDepot", "dest", "storeDest", "clientId", "clientSecret", "driveFolder", "splitGb", "s3Region", "s3Bucket", "s3AccessKey", "s3SecretKey", "lockPass", "lockAgain", "host"];
const BOX = "[data-place], [data-store], [data-numbered]";
// Marks what has to be filled in and is not, with the boxes around it. Gives back the fields.
export function markBlanks(form: HTMLFormElement, type: JobType): HTMLElement[] {
  const via = form.querySelector<HTMLInputElement>('select[name="via"], input[name="via"]:checked')?.value;
  const away = via === "docker" || via === "ssh";
  const needed = new Set([...NEEDED,
    ...(type === "gitea" || type === "perforce" || (isBuilder(type) && !away) ? ["service"] : []),
    ...(via === "docker" || (type === "docker" && away) ? ["container"] : []),
    ...(!isHeld(type) || (isBuilder(type) && away) ? ["remotePath"] : []),
  ]);
  const used = (at: HTMLElement) => inUse(at) && !at.closest("[data-removing]") && at.closest("[data-place]")?.querySelector<HTMLInputElement>('[name="placeOff"]')?.value !== "yes";
  const blank = ([...form.elements] as HTMLInputElement[]).filter((field) => needed.has(field.name) && field.type !== "hidden" && !field.value.trim() && !(field.placeholder && /secret/i.test(field.name)) && !field.matches(":disabled") && used(field));
  for (const name of ["weekdays", "drillWeekdays"]) {
    const all = [...form.querySelectorAll<HTMLInputElement>(`[name="${name}"]`)];
    if (all.length && !all[0].matches(":disabled") && !all.some((day) => day.checked) && used(all[0])) blank.push(all[0]);
  }
  const marks = new Map<Element, string>();
  for (const field of blank) {
    marks.set(field.type === "checkbox" ? field.closest("fieldset")! : field, "field");
    for (let box = field.closest(BOX); box; box = box.parentElement!.closest(BOX)) marks.set(box, "box");
  }
  for (const old of form.querySelectorAll("[data-blank]")) if (!marks.has(old)) old.removeAttribute("data-blank");
  for (const [at, what] of marks) if (at.getAttribute("data-blank") !== what) at.setAttribute("data-blank", what);
  return blank;
}