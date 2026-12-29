import { useState } from "react";
import type { JobType } from "@/lib/types";
import CheckField from "./CheckField";
import { Choose } from "./Choose";
import { me } from "./me";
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
              {me.system === "windows" ? <p>윈도우가 {of}를 부르는 이름입니다. 창 없이 뒤에서 계속 돌아가는 프로그램을 윈도우에서는 서비스라고 하고, 서비스마다 이름이 하나씩 있습니다.</p> : <p>이 PC가 {of}를 부르는 이름입니다. 뒤에서 계속 돌아가는 프로그램을 서비스라고 하고, 서비스마다 이름이 하나씩 있습니다.</p>}
              <h3>왜 필요한가요?</h3>
              <p>백업 파일을 만드는 동안 {of}를 잠깐 껐다가 다시 켜야 합니다. 이때 이 이름으로 {of}를 찾습니다. 이름이 틀리면 백업할 수 없습니다.</p>
              <h3>마음대로 정해도 되나요?</h3>
              <p>아니요. {of}를 서비스로 등록할 때 정해진 이름을 그대로 적어야 합니다.</p>
              <h3>어디서 확인하나요?</h3>
              <p>찾아보기를 누르면 이 PC의 서비스가 모두 나옵니다. {of}로 보이는 것이 맨 위에 있으니 그것을 고르세요. 직접 확인하려면 이렇게 합니다.</p>
              {me.system === "windows" ? <ol>
                <li>윈도우 시작 메뉴에서 &quot;서비스&quot;를 찾아 엽니다.</li>
                <li>목록에서 {of}를 찾아 더블클릭합니다.</li>
                <li>맨 위 &quot;서비스 이름&quot;에 나온 글자를 그대로 적습니다. 그 아래 &quot;표시 이름&quot;과 다를 수 있습니다.</li>
              </ol> : me.system === "mac" ? <p>터미널에서 ls /Library/LaunchDaemons ~/Library/LaunchAgents 를 실행하고, 나온 파일 이름에서 .plist를 뺀 것을 적습니다.</p> : <p>터미널에서 systemctl list-units --type=service 를 실행하고, 나온 이름에서 .service를 뺀 것을 적습니다.</p>}
            </div>
        </Popup>
      )}
    </>
  );
}
