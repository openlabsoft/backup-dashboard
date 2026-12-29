import { useState } from "react";
import type { JobType } from "@/lib/types";
import CheckField from "./CheckField";
import { Choose } from "./Choose";
import { systemOf } from "./me";
import Popup from "./Popup";
import styles from "./Backups.module.css";

// The Windows service name, with a button that explains what that is.
export default function ServiceField({ value, of, example, job, type }: { value?: string; of: string; example: string; job: string; type: JobType }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <CheckField name="service" text="서비스 이름" example={example} defaultValue={value} use="service">
        <Choose use="service" into="service" title="서비스 고르기" job={job} type={type} />
        <button type="button" aria-label="서비스 이름 자세히" aria-haspopup="dialog" onClick={() => setOpen(true)}>자세히</button>
      </CheckField>
      {open && (
        <Popup title="서비스 이름이란?" sign="help" onClose={() => setOpen(false)}>
            <div className={styles.explain}>
              {systemOf() === "windows" ? <p>윈도우가 {of}를 부르는 이름. 서비스는 창 없이 뒤에서 계속 돌아가는 프로그램이고, 서비스마다 이름이 하나씩 있음</p> : <p>이 PC가 {of}를 부르는 이름. 서비스는 뒤에서 계속 돌아가는 프로그램이고, 서비스마다 이름이 하나씩 있음</p>}
              <h3>용도</h3>
              <p>백업 파일을 만드는 동안 {of}를 잠깐 껐다가 다시 켬. 이때 이 이름으로 {of}를 찾음. 이름이 틀리면 백업 불가</p>
              <h3>입력값</h3>
              <p>{of}를 서비스로 등록할 때 정해진 이름 그대로</p>
              <h3>확인 방법</h3>
              <p>찾아보기에 이 PC의 서비스가 모두 나옴. {of}로 보이는 것이 맨 위. 직접 확인하는 방법:</p>
              {systemOf() === "windows" ? <ol>
                <li>윈도우 시작 메뉴에서 &quot;서비스&quot; 열기</li>
                <li>목록에서 {of}를 찾아 더블클릭</li>
                <li>맨 위 &quot;서비스 이름&quot;의 글자 그대로. 그 아래 &quot;표시 이름&quot;과 다를 수 있음</li>
              </ol> : systemOf() === "mac" ? <p>터미널에서 ls /Library/LaunchDaemons ~/Library/LaunchAgents 실행. 나온 파일 이름에서 .plist를 뺀 것</p> : <p>터미널에서 systemctl list-units --type=service 실행. 나온 이름에서 .service를 뺀 것</p>}
            </div>
        </Popup>
      )}
    </>
  );
}
