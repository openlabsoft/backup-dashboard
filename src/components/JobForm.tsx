import { useCallback, useEffect, useRef, useState } from "react";
import type { Drive, Job } from "@/lib/types";
import { FIRST, folderName, givenName, needsTemp, onlyFiles, packsTwice } from "@/lib/steps";
import CheckField from "./CheckField";
import { check } from "./check";
import { fill } from "./Choose";
import ServiceField from "./ServiceField";
import Remote from "./Remote";
import { TYPE_NAME } from "./kinds";
import { firstForm, Form, updates } from "./Method";
import Ignored from "./Ignored";
import Latest from "./Latest";
import About from "./About";
import Bubble from "./Bubble";
import { Sign } from "./Icon";
import { Finder } from "./Finder";
import { exe, forPc, me } from "./me";
import Schedule from "./Schedule";
import Storage, { startsAsFiles, startsOnDrive } from "./Storage";
import styles from "./Backups.module.css";

const source = () => ({
  folder: { label: "원본 폴더", example: forPc("예: D:\\폴더 또는 \\\\PC이름\\폴더", "예: /home/이름/폴더") },
  perforce: { label: "서버 데이터 폴더", example: forPc("예: D:\\폴더 (db.user 파일이 있는 곳)", "예: /opt/perforce/root (db.user 파일이 있는 곳)") },
  svn: { label: "SVN 저장소 폴더", example: forPc("예: D:\\Repositories (저장소 하나 또는 여러 개가 들어 있는 폴더)", "예: /srv/svn (저장소 하나 또는 여러 개가 들어 있는 폴더)") },
  gitea: { label: "Gitea 폴더", example: forPc("예: D:\\Gitea (custom, data 폴더가 있는 곳)", "예: /var/lib/gitea (custom, data 폴더가 있는 곳)") },
});

type Props = { job: Job; lender?: Drive; connection?: Drive["connection"]; locked?: boolean; onClose: () => void; onSave: (values: Record<string, unknown>) => Promise<void> };

export default function JobForm({ job, lender, connection, locked, onClose, onSave }: Props) {
  const { type } = job;
  const untouched = job.draft && job.time === undefined; // never saved from this form
  const form = useRef<HTMLFormElement>(null);
  const [error, setError] = useState("");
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

  // What the number to keep means for the space, where the backups go.
  const room = bucket ? "새 백업을 다 올린 뒤 오래된 백업 삭제. 보관 개수보다 하나 더 들어갈 공간 필요" : drive ? (asFiles ? "보관 개수가 차면 드라이브의 가장 오래된 백업을 새 내용으로 교체. 1개만 보관하면 올리는 동안 온전한 백업 없음" : "새 백업을 다 올린 뒤 드라이브의 오래된 백업 삭제. 보관 개수보다 하나 더 들어갈 공간 필요") : update ? "보관 개수가 차면 가장 오래된 백업을 새 내용으로 교체. 1개만 보관하면 백업하는 동안 온전한 백업 없음" : "새 백업이 끝난 뒤 오래된 백업 삭제. 저장할 위치에 보관 개수보다 하나 더 들어갈 공간 필요";

  return (
    <section className={styles.form} aria-labelledby="form-title">
      <form onSubmit={submit} ref={form}>
        <header ref={top} className={styles.cap}>
          <Sign of="settings" />
          <h2 id="form-title">{TYPE_NAME[type]} 백업 설정</h2>
          <p>클로드나 코덱스로도 설정 가능</p>
          <button type="button" data-close aria-expanded={asks} onClick={leave}><Sign of="close" />닫기</button>
        </header>
        {asks && (
          <Bubble frame={top} onClose={() => setAsks(false)}>
            <div className={styles.sure}>
              <b>바꾼 내용 저장</b>
              <p>저장하지 않은 내용 있음</p>
              <div>
                <button type="button" onClick={onClose}>저장 안 함</button>
                <button type="button" className={styles.primary} onClick={() => { setAsks(false); form.current!.requestSubmit(); }}>저장</button>
              </div>
            </div>
          </Bubble>
        )}
        {locked && <p className={styles.locked} role="status">백업 중에는 설정 변경 불가</p>}
        <fieldset className={styles.lock} disabled={locked}>
        {/* The same four parts in the same order for every kind: when and how many, what the files are like, what is backed up, where it goes. When and how many come first: they are what is changed most. Kept in the page for a synced one too, which always has exactly one. */}
        <Schedule job={job} untouched={!!untouched} sync={sync} onSync={setSync} drive={store === "drive"} room={room} />
        {/* Up here because the rest of the form follows from it. */}
        <div className={`${styles.group} ${styles.lead}`}>
          <h3>백업 파일 양식</h3>
          <Form type={type} form={shape} one={sync} onForm={setShape} />
          <input type="hidden" name="method" value={method ?? ""} />
          {/* One folder on a disk that is kept in step has a name of its own. */}
          <div hidden={sync && !drive}><CheckField name="prefix" text="백업 파일 이름" example={`뒤에 날짜 추가. 예: ${job.prefix || FIRST[type]}-20261228-213000`} defaultValue={job.prefix} maxLength={60} use="prefix" job={job.id} /></div>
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
        <div className={styles.group} data-temp hidden={!needsTemp({ type, method: method as Job["method"], drive: drive ? { files: asFiles } : undefined })}>
          <h3>중간 저장 폴더 설정</h3>
          <div className={styles.pair}>
            <CheckField name="tempDir" text="중간 저장 폴더" example={forPc("예: D:\\중간저장", "예: /var/tmp/backup")} defaultValue={job.tempDir} use="save" />
            <About title="중간 저장 폴더란?">
              <p>백업하는 동안만 쓰는 폴더. {drive ? "다 올리고 나면" : "저장할 위치로 다 복사하고 나면"} 여기 만든 파일 삭제</p>
              <ul>
                <li>폴더가 없으면 백업을 시작할 때 자동 생성. 없는 드라이브는 생성 불가</li>
                <li>실패하거나 취소해도 삭제. 백업 중에 PC가 꺼져서 남은 것은 다음 백업을 시작할 때 삭제</li>
                <li>이 프로그램이 만든 것만 삭제. 폴더와 안에 있던 다른 파일, 원본은 유지</li>
                <li>{packsTwice({ type, method: method as Job["method"], drive: drive ? { files: asFiles } : undefined }) ? "백업 두 개가 들어갈 빈 공간 필요" : "백업 하나가 통째로 들어갈 빈 공간 필요"}</li>
              </ul>
            </About>
          </div>
        </div>
        <Storage job={job} lender={lender} method={method} connection={connection} onDrive={setStore} onFiles={setFiles} />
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
