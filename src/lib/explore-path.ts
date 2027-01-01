// Two stores can share a folder of the disk. Then the explorer calls a place there by the store as well, so that each shows only its own backup files: "at:<store>|<path>".
export const inStore = (store: string, path: string) => `at:${store}|${path}`;
const parts = (raw: string) => /^at:([^|]*)\|([\s\S]+)$/.exec(raw);
export const realOf = (raw: string) => parts(raw)?.[2] ?? raw;
export const storeIn = (raw: string) => parts(raw)?.[1];

// What is inside of a zip is called by the zip and the way in it: "zip:<letters of the zip's own path>:<that path><way in it>". The way has / between its names, and none around it.
export const inZip = (zip: string, way = "") => `zip:${zip.length}:${zip}${way}`;
export function zipOf(raw: unknown): { zip: string; way: string } | undefined {
  const [head, long] = (typeof raw === "string" && /^zip:(\d{1,5}):/.exec(raw)) || [];
  if (head === undefined) return;
  const rest = (raw as string).slice(head.length), zip = rest.slice(0, Number(long));
  return { zip, way: rest.slice(zip.length) };
}
// As a person would write it: the path of the zip, and behind it what is in it.
export function written(raw: string): string {
  const its = zipOf(raw);
  if (!its) return realOf(raw);
  const top = realOf(its.zip), mark = top.includes("\\") ? "\\" : "/";
  return its.way ? top + mark + its.way.replaceAll("/", mark) : top;
}
// Why a file that holds others cannot be opened like a folder, by its name. Empty: it can; undefined: it holds none.
export function packNo(name: string): string | undefined {
  if (/\.zip(\.age)?(\.001)?$/i.test(name)) return "";
  if (/\.zip(\.age)?\.\d{3}$|\.z\d\d$/i.test(name)) return /\.\d{3}$/.test(name) ? "나눈 zip은 첫 파일(.001)로 열기 가능" : "이 방식으로 나눈 zip은 열어 보기 불가";
  const kind = /\.(7z|rar|tar|tgz|gz|bz2|xz|zst|iso)(\.\d{3})?$/i.exec(name)?.[1];
  return kind && `${kind.toLowerCase()} 파일은 열어 보기 불가. zip만 가능`;
}
