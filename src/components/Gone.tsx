import { useState } from "react";
import { MOST, START } from "@/lib/limits";
import type { Job } from "@/lib/types";
import { resize } from "./resize";

const WAYS = {
  trash: "따로 보관하기",
  delete: "함께 지우기",
  keep: "그대로 남겨 두기",
};
type Way = keyof typeof WAYS;


// For a backup that is kept equal to the original: what happens to what was deleted there.
export default function Gone({ job, drive }: { job: Job; drive: boolean }) {
  const server = job.type === "gitea" || job.type === "perforce"; // what is left over could harm a server that is restored
  const [chosen, setWay] = useState<Way>(job.gone ?? "trash");
  const way = server && chosen === "keep" ? "trash" : chosen;
  return (
    <>
      <label>원본에서 지운 파일은
        <select name="gone" value={way} onChange={(e) => { const to = e.target.value as Way; resize(e.currentTarget, () => setWay(to)); }}>
          {(Object.keys(WAYS) as Way[]).filter((w) => !server || w !== "keep").map((w) => <option key={w} value={w}>{w === "trash" && drive ? "드라이브 휴지통 · 30일" : w === "trash" ? `${WAYS[w]} (추천)` : WAYS[w]}</option>)}
        </select>
      </label>
      <label hidden={way !== "trash" || drive}>{`지운 파일을 보관할 날수 (일, 1~${MOST.goneDays})`}<input name="goneDays" type="number" min={1} max={MOST.goneDays} defaultValue={job.goneDays ?? START.goneDays} /></label>
    </>
  );
}
