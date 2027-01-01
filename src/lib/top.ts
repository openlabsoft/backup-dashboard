// The top of a drive or of a shared folder is no place for a store: its files would lie among everything else there. One that is there already goes on. The page asks here too.

// One way to write it, however it was typed: "E:", "e:/", "E:\." and "E:\x\.." are all "e:\". Nothing for any other path.
export function topOf(value: unknown): string | undefined {
  const typed = typeof value === "string" ? value.trim().replace(/^"|"$/g, "").trim().replaceAll("\\", "/") : "";
  const drive = /^[a-z]:/i.exec(typed)?.[0], share = drive ? undefined : /^\/\/[^/]+\/+[^/]+/.exec(typed)?.[0], top = drive ?? share;
  if (top === undefined && !typed.startsWith("/")) return;
  const left: string[] = [];
  for (const part of typed.slice(top?.length ?? 0).split("/")) {
    const name = top === undefined ? part : part.replace(/(?<=[^. ])[. ]+$/, ""); // as Windows reads it
    if (name.trim() === "..") left.pop();
    else if (top === undefined ? name !== "" && name !== "." : !/^[. ]*$/.test(name)) left.push(name);
  }
  return left.length ? undefined : top === undefined ? "/" : `${top.replace(/(?<=[^/])\/+/g, "/").replaceAll("/", "\\").toLowerCase()}\\`;
}

export const TOP = "드라이브 맨 위에는 저장 불가. 안에 있는 폴더 선택 필요";
export const TOP_NOW = "드라이브 맨 위에 저장하는 중. 안에 있는 폴더로 변경 필요";

// was: the folder that the same place has now.
export const topFault = (dest: unknown, was?: string) => { const top = topOf(dest); return top && top !== topOf(was) ? TOP : undefined; };
export function notTop(dest: unknown, was?: string, label = "") {
  const why = topFault(dest, was);
  if (why) throw new Error(label ? `${label}: ${why}` : why);
}
