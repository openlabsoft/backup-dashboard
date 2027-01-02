import { explain } from "./explain";
import type { Job, JobType } from "@/lib/types";
import styles from "./Backups.module.css";

// What the backup files look like. The program calls it `method`; its "sync" is no form at all, but a single backup that follows the original. The number to keep does for that, so only backups that were set up with it still show it.
export type Way = NonNullable<Job["method"]>;
type Choice = null | { way?: Way; update?: boolean; own?: true }; // null: this kind cannot do it, so it is not shown; own: the only one there is, which needs no value; update: a full set of backups is kept by updating the oldest one

// Every kind shows the same three forms, with the same names and in the same order, as far as it can do them.
const FORMS = ["덤프", "폴더 압축", "폴더 그대로"];
const CHOICES: Record<JobType, [Choice, Choice, Choice]> = {
  folder: [null, { way: "zip" }, { way: "copy", update: true }],
  perforce: [{ way: "checkpoint", update: true }, { way: "zip" }, { way: "copy", update: true }],
  gitea: [{ way: "dump" }, { way: "zip" }, { way: "copy", update: true }],
  svn: [{ way: "dump" }, null, { way: "hotcopy", update: true }],
  forgejo: [{ own: true }, null, null],
  gitlab: [{ own: true }, null, null],
  oracle: [{ own: true }, null, null],
  postgres: [{ own: true }, null, null],
  mssql: [{ own: true }, null, null],
  mongodb: [{ own: true }, null, null],
  mysql: [{ own: true }, null, null],
  mariadb: [{ own: true }, null, null],
  redis: [{ own: true }, null, null],
  sqlite: [{ own: true }, null, null],
  elasticsearch: [{ own: true }, null, null],
  cassandra: [{ own: true }, null, null],
  docker: [null, { own: true }, null],
  teamcity: [{ own: true }, null, null],
  jenkins: [null, { own: true }, null],
};

const best = (type: JobType) => (type === "folder" ? 1 : 0); // what a new backup starts with
export const firstForm = (type: JobType) => CHOICES[type][best(type)]?.way;

// The name of the form that a backup is set to; none yet for a draft without one.
export function formName({ type, method }: Pick<Job, "type" | "method">) {
  return FORMS[method === "sync" ? 2 : CHOICES[type].findIndex((c) => c && (c.own || (!!c.way && c.way === method)))];
}

type CardProps = { group: string; value?: string; name: string; checked: boolean; can: boolean; best?: boolean; no?: string; onPick: () => void }; // no: why it cannot be picked
export const Card = ({ group, value, name, checked, can, best: suggested, no = "지원 안 함", onPick }: CardProps) => (
  <label data-can={can}>
    <input type="radio" name={group} value={value} checked={checked} onChange={(e) => can ? onPick() : explain(e.currentTarget, no)} />
    <span><b>{name}{suggested && <em>권장</em>}{!can && <small>지원 안 함</small>}</b></span>
  </label>
);

// For a backup that was set up as a single one that follows the original: to stay so, or to change to many with a date.
export function Keeping({ one, onOne }: { one: boolean; onOne: (one: boolean) => void }) {
  return (
    <div className={styles.ways} role="radiogroup" aria-label="보관 방식">
      <Card group="keeping" name="날짜별로 여러 개" best can checked={!one} onPick={() => onOne(false)} />
      <Card group="keeping" name="하나만 두고 맞추기" can checked={one} onPick={() => onOne(true)} />
    </div>
  );
}

export function Form({ type, form, one, onForm }: { type: JobType; form?: string; one: boolean; onForm: (form: Way) => void }) {
  return (
    <div className={`${styles.ways} ${CHOICES[type].every(Boolean) ? styles.three : ""}`} role="radiogroup" aria-label="백업 파일 양식">
      {CHOICES[type].map((c, i) => {
        if (!c) return null;
        const off = one && i !== 2;
        return <Card key={FORMS[i]} group="form" name={FORMS[i]} best={type !== "folder" && i === best(type) && !one} can={!off && !!(c.way || c.own)} checked={one ? i === 2 : c.own || (!!c.way && c.way === form)} onPick={() => c.way && onForm(c.way)} />;
      })}
    </div>
  );
}
