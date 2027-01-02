import { virtualUses } from "../virtual-id";
import { CLOUDS } from "../steps";
import { notTop } from "../top";
import type { Depot, DepotView, Drive, S3 } from "../types";
import { sameFolder } from "../validate";
import { depotsOf } from "./stores";
import { cardsOn, change, type Pc, stir, w } from "./world";

// Only the displayed fields belong in the simulation. Never keep credentials
// or pass the form to the real storage, folder or cloud handlers.
export function editDepot(pc: Pc, id: string, method: string, body: Record<string, unknown>) {
  const all = depotsOf(pc), old = all.find(d => d.id === id);
  const uses = old ? virtualUses(old, cardsOn(pc.id)) : [];
  const text = (key: string) => typeof body[key] === "string" ? body[key].trim() : "";
  const edits = w.stores.edits.get(pc.id) ?? new Map<string, DepotView | null>();
  const rename = typeof body.called === "string";
  if (!old && (rename || method === "DELETE")) throw new Error("없는 저장소");
  let next: DepotView | null = null;
  if (method === "DELETE") {
    if (uses.length) throw new Error("쓰는 백업이 있어 삭제 불가");
  } else {
    const copy = old?.copy ?? (body.copy === true);
    const name = (rename ? text("called") : old?.name ?? text("name")).slice(0, 40);
    const side = all.filter(d => d.copy === copy);
    const n = old ? side.indexOf(old) + 1 : side.length + 1;
    const title = name || (copy ? `영구 저장소 ${n}` : `백업 저장소 ${n}`);
    let dest = old?.dest ?? "", drive = old?.drive;
    if (!rename) {
      const kind = text("storage"), prefix = text("s3Prefix"), bucket = text("s3Bucket");
      dest = kind === "folder" ? text("dest") : "";
      notTop(dest, old?.dest, copy ? "영구 저장소 폴더" : "백업 파일 폴더");
      drive = undefined;
      if (kind === "drive" || Object.hasOwn(CLOUDS, kind)) {
        const s3 = kind === "drive" ? undefined : { kind: kind as S3["kind"], region: text("s3Region"), bucket, prefix, accessKey: "virtual" };
        const folder = s3 ? [bucket, prefix].filter(Boolean).join("/") || "/" : text("driveFolder");
        drive = { clientId: "", folder, s3, connection: "ok", ...(body.upload === "split" && { split: true, splitGb: Number(body.splitGb) || undefined }) } satisfies Drive;
      }
    }
    const lacks = rename ? old!.lacks : dest || drive?.folder ? "" : "설정 필요";
    next = { id, pc: pc.id, name, title, copy, dest, drive, lacks, ...(copy && drive && { forCards: true as const }), uses: [] };
    for (const use of uses) {
      const job = w.jobs.get(use.job)!;
      const place = (p: { depot?: { id: string; sub: string } }) => p.depot?.id === id
        ? { ...(!rename && { dest, drive }), depot: { ...p.depot, name: title } } : undefined;
      change(job.id, {
        ...place(job),
        more: job.more?.map(p => ({ ...p, ...place(p) })),
        stores: job.stores?.map(s => s.depot?.id === id ? { ...s, dest, depot: { ...s.depot, name: title } } : s),
        ...(job.cloudStores && { cloudStores: job.cloudStores.map(s => s.link === id ? { ...s, name, title, drive, lacks } : s) }),
        copies: (job.copies ?? 0) + 1,
      });
    }
  }
  edits.set(id, next);
  w.stores.edits.set(pc.id, edits);
  w.tasks.looks.delete(pc.id); w.tasks.sights.delete(pc.id); w.tasks.pages.delete(pc.id);
  stir(pc.id);
  return { ok: true, lacks: next?.lacks, ...(next && !rename && sameFolder([...all.filter((d) => d.id !== id), next] as Depot[], next as Depot).length > 0 && { same: true as const }) };
}
