import type { Job, JobType } from "@/lib/types";
import styles from "./Backups.module.css";

// What the backup files look like. The program calls it `method`; its "sync" is no form at all, but a single backup that follows the original. The number to keep does for that, so only backups that were set up with it still show it.
export type Way = NonNullable<Job["method"]>;
type Choice = null | { way?: Way; about: string; update?: boolean; own?: true }; // null: this kind cannot do it, so it is not shown; own: the only one there is, which needs no value; update: a full set of backups is kept by updating the oldest one

// Every kind shows the same three forms, with the same names and in the same order, as far as it can do them.
const FORMS = ["덤프", "폴더 압축", "폴더 그대로"];
const EASY = "압축 없이 폴더 모양 그대로 복사. 되살리기 쉬움";
const ZIP = "폴더 전체를 압축 파일 하나로 만듦. 그동안 서버 정지";
const CHOICES: Record<JobType, [Choice, Choice, Choice]> = {
  folder: [null, { way: "zip", about: "폴더 전체를 압축 파일 하나로 만듦" }, { way: "copy", about: "압축 없이 폴더 모양 그대로 복사. 바뀐 파일만 복사해서 빠름", update: true }],
  perforce: [{ way: "checkpoint", about: "퍼포스가 지원하는 체크포인트. 서버 정지 시간이 짧음", update: true }, { way: "zip", about: ZIP }, { way: "copy", about: EASY, update: true }],
  gitea: [{ way: "dump", about: "Gitea가 지원하는 gitea dump. 그동안 서버 정지" }, { way: "zip", about: ZIP }, { way: "copy", about: EASY, update: true }],
  svn: [{ way: "dump", about: "SVN이 지원하는 svnadmin dump. 그동안 서버 정지. 다른 버전의 SVN으로도 복구 가능" }, null, { way: "hotcopy", about: "저장소를 폴더 모양 그대로 복사. 그동안 서버 정지. 저장소가 크면 더 빠름", update: true }],
  forgejo: [{ own: true, about: "Forgejo가 지원하는 forgejo dump. 그동안 서버 정지" }, null, null],
  gitlab: [{ own: true, about: "GitLab이 지원하는 gitlab-backup에 설정과 비밀키 포함. 그동안 서버 정지" }, null, null],
};
const ONE_ONLY = "\"하나만 두고 맞추기\"는 폴더 그대로만 지원";

const best = (type: JobType) => (type === "folder" ? 1 : 0); // what a new backup starts with
export const firstForm = (type: JobType) => CHOICES[type][best(type)]!.way;

// The forms that a kind can have, each with a page of its own in the settings; undefined: the only one there is.
export const formsOf = (type: JobType) => CHOICES[type].flatMap((c) => (c ? [c.way] : []));

// The name of the form that a backup is set to; none yet for a draft without one.
export function formName({ type, method }: Pick<Job, "type" | "method">) {
  return FORMS[method === "sync" ? 2 : CHOICES[type].findIndex((c) => c && (c.own || (!!c.way && c.way === method)))];
}

type CardProps = { group: string; value?: string; name: string; about: string; checked: boolean; can: boolean; best?: boolean; onPick: () => void };
export const Card = ({ group, value, name, about, checked, can, best: suggested, onPick }: CardProps) => (
  <label data-can={can}>
    <input type="radio" name={group} value={value} checked={checked} disabled={!can} onChange={onPick} />
    <span><b>{name}{suggested && <em>권장</em>}{!can && <small>지원 안 함</small>}</b>{about}</span>
  </label>
);

// For a backup that was set up as a single one that follows the original: to stay so, or to change to many with a date.
export function Keeping({ one, onOne }: { one: boolean; onOne: (one: boolean) => void }) {
  return (
    <div className={styles.ways} role="radiogroup" aria-label="보관 방식">
      <Card group="keeping" name="날짜별로 여러 개" about="백업할 때마다 날짜를 붙여 따로 보관. 지난 백업으로 복구 가능" best can checked={!one} onPick={() => onOne(false)} />
      <Card group="keeping" name="하나만 두고 맞추기" about="백업을 하나만 두고 원본과 같게 맞춤(동기화). 공간은 적게 쓰지만 지난 백업으로 복구 불가" can checked={one} onPick={() => onOne(true)} />
    </div>
  );
}

// The forms as tabs: what was chosen hangs together with what is below. All that is said about them lies in one place, so that nothing moves when another is chosen.
export function Form({ type, form, one, onForm }: { type: JobType; form?: string; one: boolean; onForm: (form: Way) => void }) {
  const tabs = CHOICES[type].flatMap((c, i) => {
    if (!c) return [];
    const off = one && i !== 2;
    return [{ c, name: FORMS[i], can: !off && !!(c.way || c.own), best: type !== "folder" && i === best(type) && !one, checked: one ? i === 2 : !!c.own || (!!c.way && c.way === form) }];
  });
  return (
    <>
      <div className={styles.tabs} role="radiogroup" aria-label="백업 파일 양식">
        {tabs.map(({ c, name, can, best: suggested, checked }) => (
          <label key={name} data-can={can} title={can ? undefined : ONE_ONLY}>
            <input type="radio" name="form" checked={checked} disabled={!can} onChange={() => c.way && onForm(c.way)} />
            {name}{suggested && <em>권장</em>}
          </label>
        ))}
      </div>
      <div className={styles.either}>{tabs.map(({ c, name, checked }) => <p key={name} className={styles.soft} data-off={!checked}>{c.about}</p>)}</div>
    </>
  );
}
