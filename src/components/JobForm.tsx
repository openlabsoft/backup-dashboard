import { useCallback, useEffect, useRef, useState } from "react";
import type { Drive, Job, JobType } from "@/lib/types";
import { FIRST, folderName, givenName, needsTemp, onlyFiles } from "@/lib/steps";
import CheckField from "./CheckField";
import { check } from "./check";
import { fill } from "./Choose";
import ServiceField from "./ServiceField";
import Remote from "./Remote";
import Gone from "./Gone";
import { firstForm, Form, Keeping, updates } from "./Method";
import Ignored from "./Ignored";
import Latest from "./Latest";
import About from "./About";
import Bubble from "./Bubble";
import { Sign } from "./Icon";
import { Finder } from "./Finder";
import { exe, forPc, me } from "./me";
import Storage, { startsAsFiles, startsOnDrive } from "./Storage";
import styles from "./Backups.module.css";

// In the order of the menu.
export const TYPE_NAME: Record<JobType, string> = { gitea: "Gitea", perforce: "퍼포스", forgejo: "Forgejo", gitlab: "GitLab", svn: "SVN", folder: "일반 폴더" };

const source = () => ({
  folder: { label: "원본 폴더", example: forPc("예: D:\\폴더 또는 \\\\PC이름\\폴더", "예: /home/이름/폴더") },
  perforce: { label: "서버 데이터 폴더", example: forPc("예: D:\\폴더 (db.user 파일이 있는 곳)", "예: /opt/perforce/root (db.user 파일이 있는 곳)") },
  svn: { label: "SVN 저장소 폴더", example: forPc("예: D:\\Repositories (저장소 하나 또는 여러 개가 들어 있는 폴더)", "예: /srv/svn (저장소 하나 또는 여러 개가 들어 있는 폴더)") },
  gitea: { label: "Gitea 폴더", example: forPc("예: D:\\Gitea (custom, data 폴더가 있는 곳)", "예: /var/lib/gitea (custom, data 폴더가 있는 곳)") },
});

const OFF: Partial<Record<JobType, string>> = { gitlab: "서버에 백업 파일이 잠깐 만들어지므로 서버에도 빈 공간이 필요합니다.", svn: "서비스 이름을 비워 두면 서버를 끄지 않습니다. 서버 없이 폴더로만 쓸 때만 비워 두세요." };

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

// What a form starts with, until it is saved for the first time. The days of the way of repeating that was not chosen stay on offer after that.
const START = { keep: 3, days: 5, weekdays: [3, 6], time: "21:30", retryMinutes: 30 };

type Props = { job: Job; lender?: Drive; connection?: Drive["connection"]; locked?: boolean; onClose: () => void; onSave: (values: Record<string, unknown>) => Promise<void> };

export default function JobForm({ job, lender, connection, locked, onClose, onSave }: Props) {
  const { type } = job;
  const untouched = job.draft && job.time === undefined; // never saved from this form
  const weekdays = untouched || !job.weekdays ? START.weekdays : job.weekdays;
  const days = untouched || job.weekdays ? START.days : job.days || undefined;
  const form = useRef<HTMLFormElement>(null);
  const [error, setError] = useState("");
  const [repeat, setRepeat] = useState(untouched || job.weekdays ? "weekdays" : "days");
  const [miss, setMiss] = useState(job.wait ? "wait" : "retry");
  const [sync, setSync] = useState(job.method === "sync"); // always exactly one
  const [shape, setShape] = useState<string>((job.method !== "sync" && job.method) || (type === "folder" && !untouched ? "copy" : firstForm(type)!));
  const method = sync ? "sync" : shape;
  const update = updates(type, method);
  const [store, setStore] = useState<string>(job.drive?.s3?.kind ?? (startsOnDrive(job) ? "drive" : "folder"));
  const drive = store !== "folder", bucket = drive && store !== "drive"; // on the internet; not Google's
  const [files, setFiles] = useState(startsAsFiles(job)); // to Drive as a folder
  const asFiles = onlyFiles({ type, method: method as Job["method"] }) || (method === "copy" && files);
  const [from, setFrom] = useState(job.source); // what is to be backed up, as typed now
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const values = { ...Object.fromEntries(data), weekdays: data.getAll("weekdays") };
    setSaving(true);
    setError("");
    try {
      await onSave(values);
    } catch (problem) {
      setError((problem as Error).message);
      setSaving(false);
    }
  }

  // Closing does not throw away what was changed without a word: it asks first.
  const top = useRef<HTMLElement>(null);
  const before = useRef("");
  const [asks, setAsks] = useState(false);
  const filled = () => JSON.stringify([...new FormData(form.current!)]);
  useEffect(() => { before.current = filled(); }, []);
  const leave = () => (locked || filled() === before.current ? onClose() : setAsks(!asks));

  // Presses the test button of every field in sight; each shows its own result.
  function testAll(blanks: boolean) {
    for (const button of form.current!.querySelectorAll<HTMLButtonElement>("button[data-test]")) {
      const input = button.closest(`.${styles.field}`)!.querySelector("input")!;
      const blank = !input.value && !input.placeholder; // a saved secret shows only a placeholder
      if (button.offsetParent && (blanks || !blank)) button.click();
    }
  }
  useEffect(() => testAll(false), []); // once, when the settings open
  const tested = useCallback(() => { setTimeout(() => testAll(false)); }, []); // after the fields have their new values

  // Until it has a name of its own, a folder gives its name to the backup files.
  const given = useRef(type === "folder" && !job.source && givenName(job.prefix) ? job.prefix : undefined);
  const wait = useRef<ReturnType<typeof setTimeout>>(undefined);
  function nameAfter(source: string) {
    clearTimeout(wait.current);
    if (given.current === undefined) return;
    wait.current = setTimeout(async () => {
      const box = form.current?.querySelector<HTMLInputElement>('input[name="prefix"]');
      const wanted = folderName(source) || job.prefix!;
      for (let n = 1; n < 30; n++) {
        const one = n === 1 ? wanted : `${wanted}-${String(n).padStart(2, "0")}`;
        if (!box || box.value !== given.current || one === given.current) return; // somebody typed a name
        if (!(await check({ value: one, use: "prefix", job: job.id })).good) continue;
        if (box.value !== given.current) return;
        given.current = one;
        fill(box, one);
        box.closest(`.${styles.field}`)?.querySelector<HTMLButtonElement>("button[data-test]")?.click();
        return;
      }
    }, 400);
  }
  useEffect(() => () => clearTimeout(wait.current), []);

  const all = <button type="button" onClick={() => testAll(true)}>모두 테스트</button>;
  const server = type === "perforce" || type === "gitea";
  const notes = [
    type !== "folder" && `기록과 파일이 어긋나지 않게 ${TYPE_NAME[type]} 서버를 끄고 백업합니다. 끝나면 저절로 다시 켜고, 백업이 실패하거나 취소해도 다시 켭니다.`,
    server && method === "zip" && `압축이 끝날 때까지 ${TYPE_NAME[type]} 서버가 꺼져 있습니다. 폴더가 크면 오래 걸립니다.`,
    server && (sync || (method === "copy" && !(drive && !files))) && "파일 대부분은 서버를 켜 둔 채 미리 복사하고, 서버를 끈 뒤 바뀐 파일만 다시 복사합니다.",
    server && method === "copy" && drive && !files && `파일 하나로 묶는 동안 ${TYPE_NAME[type]} 서버가 꺼져 있습니다. 올리는 동안에는 켜져 있습니다.`,
    type === "gitea" && method !== "dump" && "데이터베이스가 SQLite이고 모든 파일이 Gitea 폴더 안에 있을 때만 쓸 수 있습니다. 아니면 백업할 때 알려 드리니 덤프를 쓰세요.",
    type === "folder" && "백업할 때 다른 프로그램이 쓰고 있는 파일은 읽지 못해 실패할 수 있습니다. 작업하지 않는 시각으로 정하세요.",
    OFF[type],
  ].filter((note): note is string => !!note);

  return (
    <section className={styles.form} aria-labelledby="form-title">
      <form onSubmit={submit} ref={form}>
        <header ref={top} className={styles.cap}>
          <Sign of="settings" />
          <h2 id="form-title">{TYPE_NAME[type]} 백업 설정</h2>
          <p>설정이 복잡하면 클로드나 코덱스에 부탁하세요.</p>
          <button type="button" data-close aria-expanded={asks} onClick={leave}><Sign of="close" />닫기</button>
        </header>
        {asks && (
          <Bubble frame={top} onClose={() => setAsks(false)}>
            <div className={styles.sure}>
              <b>바꾼 내용을 저장할까요?</b>
              <p>아직 저장하지 않았습니다.</p>
              <div>
                <button type="button" onClick={onClose}>저장 안 함</button>
                <button type="button" className={styles.primary} onClick={() => { setAsks(false); form.current!.requestSubmit(); }}>저장</button>
              </div>
            </div>
          </Bubble>
        )}
        {locked && <p className={styles.locked} role="status">백업 중에는 설정을 바꿀 수 없습니다.</p>}
        <fieldset className={styles.lock} disabled={locked}>
        {/* The same four parts in the same order for every kind: when and how many, what the files are like, what is backed up, where it goes. When and how many come first: they are what is changed most. Kept in the page for a synced one too, which always has exactly one. */}
        <div className={`${styles.group} ${styles.lead}`}>
          <h3>백업 주기 및 개수</h3>
          {job.method === "sync" && <Keeping one={sync} onOne={setSync} />}
          {sync && <Gone job={job} drive={store === "drive"} />}
          <div className={styles.across}>
            <label>백업 주기
              <select name="repeat" value={repeat} onChange={(e) => setRepeat(e.target.value)} required>
                <option value="days">며칠마다</option>
                <option value="weekdays">요일</option>
              </select>
            </label>
            <label>백업 시작 시각<input name="time" type="time" defaultValue={job.time ?? START.time} /></label>
            <label data-off={sync}>백업 파일 최대 보관 개수<input name="keep" type="number" min={1} max={100} defaultValue={untouched ? START.keep : job.keep || undefined} /></label>
          </div>
          {/* Both are always there, one on the other, so that nothing below moves when the other is chosen. */}
          <div className={styles.either}>
            <label data-off={repeat !== "days"}>며칠마다 (일)<input name="days" type="number" min={1} max={365} defaultValue={days} disabled={repeat !== "days"} /></label>
            <fieldset className={styles.weekdays} data-off={repeat !== "weekdays"} disabled={repeat !== "weekdays"}>
              <legend>요일</legend>
              {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                <label key={d}><input type="checkbox" name="weekdays" value={d} defaultChecked={weekdays.includes(d)} />{WEEKDAYS[d]}</label>
              ))}
            </fieldset>
          </div>
          <div className={styles.across}>
            <label>실패하거나 못 했을 때
              <select name="miss" value={miss} onChange={(e) => setMiss(e.target.value)}>
                <option value="retry">다시 하기</option>
                <option value="wait">다음 백업 때까지 기다리기</option>
              </select>
            </label>
            <label data-off={miss === "wait"}>다시 할 간격 (분)<input name="retryMinutes" type="number" min={1} max={10080} defaultValue={(job.retryMinutes ?? START.retryMinutes) || undefined} /></label>
          </div>
          <div className={styles.either}>
            <p className={styles.soft} data-off={miss !== "wait"}>실패하거나 PC가 꺼져 있어서 못 해도 다시 하지 않고, 다음 백업 시각까지 기다립니다.</p>
            <p className={styles.soft} data-off={miss === "wait"}>실패하면 정한 간격마다 될 때까지 다시 합니다. PC가 꺼져 있어서 못 한 백업은 PC가 켜지면 합니다.</p>
          </div>
          <p className={styles.soft} hidden={sync}>{bucket ? "새 백업을 다 올린 뒤에 오래된 백업을 바로 지웁니다. 보관 개수보다 하나 더 들어갈 공간이 필요합니다." : drive ? (asFiles ? "보관 개수가 차면 드라이브에서 가장 오래된 백업을 새 내용으로 바꿉니다. 1개만 보관하면 올리는 동안에는 온전한 백업이 없습니다." : "새 백업을 다 올린 뒤에 오래된 백업을 드라이브에서 바로 지웁니다. 보관 개수보다 하나 더 들어갈 공간이 필요합니다.") : update ? "보관 개수가 차면 가장 오래된 백업을 새 내용으로 바꿉니다. 1개만 보관하면 백업하는 동안에는 온전한 백업이 없습니다." : "새 백업이 다 끝난 뒤에 오래된 백업을 지우므로, 저장할 위치에 보관 개수보다 하나 더 들어갈 공간이 필요합니다."}</p>
        </div>
        {/* Up here because the rest of the form follows from it. */}
        <div className={`${styles.group} ${styles.lead}`}>
          <h3>백업 파일 양식</h3>
          <Form type={type} form={shape} one={sync} onForm={setShape} />
          <input type="hidden" name="method" value={method ?? ""} />
          {/* One folder on a disk that is kept in step has a name of its own. */}
          <div hidden={sync && !drive}><CheckField name="prefix" text="백업 파일 이름" example={`뒤에 날짜가 붙습니다. 예: ${job.prefix || FIRST[type]}-20261228-213000`} defaultValue={job.prefix} maxLength={60} use="prefix" job={job.id} /></div>
        </div>
        <div className={styles.group}>
          <h3>{TYPE_NAME[type]} 위치 설정</h3>
          {type === "perforce" || type === "gitea" || type === "svn" ? <Finder type={type} now={!!untouched} onFilled={tested}>{all}</Finder> : <div className={styles.right}>{all}</div>}
          {(type === "forgejo" || type === "gitlab") && <Remote job={job} type={type} />}
          {type === "svn" && <ServiceField job={job.id} type={type} value={job.service} of="SVN" example={forPc("예: VisualSVNServer (서버 없이 폴더로만 쓰면 비워 둠)", me.system === "mac" ? "예: homebrew.mxcl.subversion (서버 없이 폴더로만 쓰면 비워 둠)" : "예: svnserve (서버 없이 폴더로만 쓰면 비워 둠)")} />}
          {type === "svn" && <CheckField name="program" text={`${exe("svnadmin")} 위치`} example={forPc("예: C:\\Program Files\\VisualSVN Server\\bin\\svnadmin.exe", "예: /usr/bin/svnadmin")} defaultValue={job.program} use="svnadmin" />}
          {type === "perforce" && (
            <div className={styles.pair}>
              <CheckField name="address" text="서버 주소" example="예: localhost:1666" defaultValue={job.address} use="address" />
              <ServiceField job={job.id} type={type} value={job.service} of="퍼포스" example={forPc("예: Perforce", me.system === "mac" ? "예: com.perforce.p4d" : "예: p4d")} />
            </div>
          )}
          {type === "perforce" && <div hidden={method !== "checkpoint"}><CheckField name="program" text={`${exe("p4d")} 위치`} example={forPc("예: C:\\Program Files\\Perforce\\Server\\p4d.exe", "예: /opt/perforce/sbin/p4d")} defaultValue={job.program} use="p4d" /></div>}
          {type === "gitea" && <div hidden={method !== "dump"}><CheckField name="program" text="실행 파일 위치" example={forPc("예: D:\\Gitea\\gitea-28.4.0-windows-amd64.exe", "예: /usr/local/bin/gitea")} defaultValue={job.program} use="program" /></div>}
          {type !== "forgejo" && type !== "gitlab" && <CheckField name="source" text={source()[type].label} example={source()[type].example} defaultValue={job.source} use={type} onChange={(e) => { setFrom(e.target.value); nameAfter(e.target.value); }} />}
          {type === "folder" && <><Ignored saved={job.skip ?? []} at={from} /><Latest saved={!!job.latest} at={from} /></>}
          {type === "gitea" && (
            <>
              <CheckField name="configFile" text="설정 파일 위치" example={forPc("예: D:\\Gitea\\custom\\conf\\app.ini", "예: /etc/gitea/app.ini")} defaultValue={job.configFile} use="file" />
              <div className={styles.pair}>
                <ServiceField job={job.id} type={type} value={job.service} of="Gitea" example={forPc("예: gitea", me.system === "mac" ? "예: homebrew.mxcl.gitea" : "예: gitea")} />
                <CheckField name="healthUrl" text="상태 확인 주소" example="예: http://localhost:3100/api/healthz" defaultValue={job.healthUrl} use="health" />
              </div>
            </>
          )}
        </div>
        {/* Used only while a backup runs: a part of its own, between what is backed up and where it goes. */}
        <div className={styles.group} hidden={!needsTemp({ type, method: method as Job["method"], drive: drive ? { files: asFiles } : undefined })}>
          <h3>중간 저장 폴더 설정</h3>
          <div className={styles.pair}>
            <CheckField name="tempDir" text="중간 저장 폴더" example={forPc("예: D:\\중간저장", "예: /var/tmp/backup")} defaultValue={job.tempDir} use="save" />
            <About title="중간 저장 폴더란?">
              <p>백업하는 동안만 쓰는 자리입니다. {drive ? "다 올리고 나면" : "저장할 위치로 다 복사하고 나면"} 여기 만든 파일을 지웁니다.</p>
              <ul>
                <li>폴더가 없으면 백업을 시작할 때 저절로 만듭니다. 없는 드라이브는 만들지 못합니다.</li>
                <li>실패하거나 취소해도 지웁니다. 백업 중에 PC가 꺼져서 남은 것은 다음 백업을 시작할 때 지웁니다.</li>
                <li>이 프로그램이 만든 것만 지웁니다. 이 폴더와 안에 있던 다른 파일, 원본은 그대로 둡니다.</li>
                <li>백업 하나가 통째로 들어갈 만큼 빈 공간이 있어야 합니다.</li>
              </ul>
            </About>
          </div>
        </div>
        <Storage job={job} lender={lender} method={method} connection={connection} onDrive={setStore} onFiles={setFiles} />
        {notes.length > 0 && <div className={`${styles.about} ${styles.notes}`}><p>알아 두세요</p><ul>{notes.map((note) => <li key={note}>{note}</li>)}</ul></div>}
        </fieldset>
        {error && <p className={styles.alert} role="alert">{error}</p>}
        <div className={styles.actions}>
          <button type="submit" className={styles.primary} disabled={saving || locked}>저장</button>
          <button type="button" className={styles.quiet} onClick={onClose}>{locked ? "닫기" : "취소"}</button>
        </div>
      </form>
    </section>
  );
}
