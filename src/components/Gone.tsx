import { useState } from "react";
import { MOST, START } from "@/lib/limits";
import type { Job } from "@/lib/types";
import { resize } from "./resize";
import styles from "./Backups.module.css";

const WAYS = {
  trash: "따로 보관하기",
  delete: "함께 지우기",
  keep: "그대로 남겨 두기",
};
type Way = keyof typeof WAYS;

function explain(way: Way, drive: boolean, svn: boolean): string[] {
  const what = svn ? "저장소를" : "파일을";
  return [
    ...(way === "trash" && drive ? [`원본에서 ${what} 지우면 드라이브 휴지통으로 이동. 30일 뒤 구글이 완전히 삭제`, "그 전에는 드라이브 휴지통에서 복구 가능"] : []),
    ...(way === "trash" && !drive ? [`원본에서 ${what} 지우면 백업에서는 "지운 파일" 폴더로 이동. 아래 날수가 지나면 삭제`, "그 안의 날짜 폴더에서 복구 가능"] : []),
    ...(way === "delete" ? [`원본에서 ${what} 지우면 ${drive ? "드라이브" : "백업"}에서도 바로 삭제. 원본과 똑같고 공간을 가장 적게 사용`, "실수로 지운 것도 다음 백업 때 함께 삭제. 복구 불가"] : []),
    ...(way === "keep" ? [`원본에서 ${what} 지워도 백업에는 유지`, "지운 것이 쌓여 백업이 점점 커짐"] : []),
    `내용이 바뀐 파일은 새 내용으로 덮어씀. 바뀌기 전 내용까지 보관하는 방식은 위의 "날짜별로 여러 개"`,
    "백업이 하나뿐이라, 백업 중이거나 중간에 실패하면 온전한 백업이 없을 수 있음",
  ];
}

// For a backup that is kept equal to the original: what happens to what was deleted there.
export default function Gone({ job, drive }: { job: Job; drive: boolean }) {
  const server = job.type === "gitea" || job.type === "perforce"; // what is left over could harm a server that is restored
  const [chosen, setWay] = useState<Way>(job.gone ?? "trash");
  const way = server && chosen === "keep" ? "trash" : chosen;
  return (
    <>
      <label>원본에서 지운 파일은
        <select name="gone" value={way} onChange={(e) => { const to = e.target.value as Way; resize(e.currentTarget, () => setWay(to)); }}>
          {(Object.keys(WAYS) as Way[]).filter((w) => !server || w !== "keep").map((w) => <option key={w} value={w}>{w === "trash" ? `${WAYS[w]} (추천)` : WAYS[w]}</option>)}
        </select>
      </label>
      <div className={styles.about} aria-live="polite">
        <p>{WAYS[way]}란?</p>
        <ul>{explain(way, drive, job.type === "svn").map((line) => <li key={line}>{line}</li>)}</ul>
      </div>
      <label hidden={way !== "trash" || drive}>{`지운 파일을 보관할 날수 (일, 1~${MOST.goneDays})`}<input name="goneDays" type="number" min={1} max={MOST.goneDays} defaultValue={job.goneDays ?? START.goneDays} /></label>
    </>
  );
}
