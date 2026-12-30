import { useState } from "react";
import type { FileSource, JobView, PcView } from "@/lib/types";
import DrillLog from "./DrillLog";
import { ownTest } from "./own-test";
import Popup from "./Popup";

// Tests one backup file. However it is closed, the test that was started in it is stopped. While there is one, it asks before.
export default function DrillWindow({ job, list, pcOf, file, source, onWrong, onClose }: { job: JobView; list: PcView[]; pcOf?: (job: { pc?: string }) => string; file: string; source?: FileSource; onWrong: (e: unknown) => void; onClose: () => void }) {
  const [asks, setAsks] = useState(false);
  const [own] = useState(() => ownTest(job, () => setAsks(false)));
  return (
    <Popup wide title="복원 테스트" sign="restore" guard={{ text: "닫으면 테스트가 중단됩니다. 닫으시겠습니까?", holds: own.going, asks, onAsk: setAsks }} onClose={() => { own.close().catch(onWrong); onClose(); }}>
      <DrillLog list={list} jobs={[job]} pcOf={pcOf} file={file} source={source} own={own} label="복원 테스트" />
    </Popup>
  );
}
