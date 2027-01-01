import { tailParts } from "./places";
import { FIXED } from "./fixed";
import { windows } from "./platform";

export function folderName(wanted: unknown) {
  const name = typeof wanted === "string" ? wanted.trim().normalize("NFC") : "";
  if (!name) throw new Error("폴더 이름 필요");
  if (/[\\/:*?"<>|\0-\x1f]/.test(name) || /^\.+$|\.$/.test(name) || new TextEncoder().encode(name).length > FIXED.tailBytes || (windows && /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name))) throw new Error("폴더 이름으로 쓸 수 없음. \\ / : * ? \" < > | 사용 불가");
  return name;
}

export function folderPath(raw: unknown) {
  const parts = tailParts(typeof raw === "string" ? raw : "");
  if (!parts.length) throw new Error("폴더 이름 필요");
  if (parts.length > FIXED.tailLevels) throw new Error("잘못된 폴더 이름");
  const sub = parts.map(folderName).join("/");
  if (new TextEncoder().encode(sub).length > FIXED.tailBytes) throw new Error("잘못된 폴더 이름");
  return sub;
}
