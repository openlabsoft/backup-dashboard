import type { Job, JobType } from "@/lib/types";
import styles from "./Backups.module.css";

// What the backup files look like. The program calls it `method`; its "sync" is no form at all, but a single backup that follows the original. The number to keep does for that, so only backups that were set up with it still show it.
export type Way = NonNullable<Job["method"]>;
type Choice = { way?: Way; about: string; update?: boolean; own?: true }; // way: missing when this kind cannot do it; own: the only one there is, which needs no value; update: a full set of backups is kept by updating the oldest one

// Every kind shows the same three forms, with the same names and in the same order.
const FORMS = ["덤프", "폴더 압축", "폴더 그대로"];
const far = (name: string) => `${name} 서버는 도커나 리눅스 서버 안에서 돌아서, 이 PC가 그 폴더를 직접 열 수 없습니다. 덤프에 저장소와 데이터가 모두 들어 있으니 덤프면 충분합니다.`;
const EASY = "압축하지 않고 폴더 모양 그대로 복사합니다. 되살리기 쉽습니다.";
const ZIP = "폴더 전체를 압축 파일 하나로 만듭니다. 그동안 서버가 꺼집니다.";
const CHOICES: Record<JobType, [Choice, Choice, Choice]> = {
  folder: [{ about: "덤프는 퍼포스나 Gitea 같은 서버가 만들어 주는 것입니다. 일반 폴더에는 서버가 없습니다." }, { way: "zip", about: "폴더 전체를 압축 파일 하나로 만듭니다." }, { way: "copy", about: "압축하지 않고 폴더 모양 그대로 복사합니다. 바뀐 파일만 복사해서 빠릅니다.", update: true }],
  perforce: [{ way: "checkpoint", about: "퍼포스가 지원하는 체크포인트로 만듭니다. 서버가 꺼지는 시간이 짧습니다.", update: true }, { way: "zip", about: ZIP }, { way: "copy", about: EASY, update: true }],
  gitea: [{ way: "dump", about: "Gitea가 지원하는 gitea dump로 만듭니다. 그동안 서버가 꺼집니다." }, { way: "zip", about: ZIP }, { way: "copy", about: EASY, update: true }],
  svn: [{ way: "dump", about: "SVN이 지원하는 svnadmin dump로 만듭니다. 다른 버전의 SVN으로도 되살릴 수 있습니다." }, { about: "덤프가 이미 압축 파일입니다. 압축 파일로 받으려면 덤프를 고르세요." }, { way: "hotcopy", about: "저장소를 폴더 모양 그대로 복사합니다. 저장소가 크면 이것이 더 빠릅니다.", update: true }],
  forgejo: [{ own: true, about: "Forgejo가 지원하는 forgejo dump로 만듭니다. 서버는 켜 둡니다." }, { about: far("Forgejo") }, { about: far("Forgejo") }],
  gitlab: [{ own: true, about: "GitLab이 지원하는 gitlab-backup에 설정과 비밀키까지 넣습니다. 서버는 켜 둡니다." }, { about: far("GitLab") }, { about: far("GitLab") }],
};
const ONE_ONLY = "\"하나만 두고 맞추기\"에서는 폴더 그대로만 됩니다.";

const best = (type: JobType) => (type === "folder" ? 2 : 0);
export const firstForm = (type: JobType) => CHOICES[type][best(type)].way;
export const updates = (type: JobType, way?: string) => !!CHOICES[type].find((c) => c.way && c.way === way)?.update;

// The name of the form that a backup is set to; none yet for a draft without one.
export function formName({ type, method }: Pick<Job, "type" | "method">) {
  return FORMS[method === "sync" ? 2 : CHOICES[type].findIndex((c) => c.own || (!!c.way && c.way === method))];
}

type CardProps = { group: string; name: string; about: string; checked: boolean; can: boolean; best?: boolean; onPick: () => void };
const Card = ({ group, name, about, checked, can, best: suggested, onPick }: CardProps) => (
  <label data-can={can}>
    <input type="radio" name={group} checked={checked} disabled={!can} onChange={onPick} />
    <span><b>{name}{suggested && <em>권장</em>}{!can && <small>지원 안 함</small>}</b>{about}</span>
  </label>
);

// For a backup that was set up as a single one that follows the original: to stay so, or to change to many with a date.
export function Keeping({ one, onOne }: { one: boolean; onOne: (one: boolean) => void }) {
  return (
    <div className={styles.ways} role="radiogroup" aria-label="보관 방식">
      <Card group="keeping" name="날짜별로 여러 개" about="백업할 때마다 날짜를 붙여 따로 남깁니다. 지난 백업으로 돌아갈 수 있습니다." best can checked={!one} onPick={() => onOne(false)} />
      <Card group="keeping" name="하나만 두고 맞추기" about="백업을 하나만 두고 원본과 같게 맞춥니다(동기화). 자리는 적게 쓰지만 지난 백업으로 돌아갈 수 없습니다." can checked={one} onPick={() => onOne(true)} />
    </div>
  );
}

export function Form({ type, form, one, onForm }: { type: JobType; form?: string; one: boolean; onForm: (form: Way) => void }) {
  return (
    <div className={`${styles.ways} ${styles.three}`} role="radiogroup" aria-label="백업 파일 양식">
      {CHOICES[type].map((c, i) => {
        const off = one && i !== 2;
        return <Card key={FORMS[i]} group="form" name={FORMS[i]} about={off && c.way ? ONE_ONLY : c.about} best={i === best(type) && !one} can={!off && !!(c.way || c.own)} checked={one ? i === 2 : c.own || (!!c.way && c.way === form)} onPick={() => c.way && onForm(c.way)} />;
      })}
    </div>
  );
}
