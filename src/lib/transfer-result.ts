// Shared by real and simulated copy stores. A duplicate is a successful no-op.
export class TransferResult {
  done = 0;
  dropped = 0; // moved, but it was there already: only the original went
  present = 0;
  replaced = 0;
  failed = 0;
  private readonly reasons = new Set<string>();

  fail(error: unknown) {
    this.failed++;
    this.reasons.add((error instanceof Error ? error.message : String(error)).replace(/\s+/g, " ").trim() || "처리 실패");
  }

  static readonly DROPPED = "이미 있어 원본만 삭제"; // the same for one file

  text(move: boolean) {
    if (!this.done && !this.dropped && !this.replaced && !this.failed) return "이미 있음";
    return [
      this.done && (move ? `${this.done}개 이동` : `${this.done}개 복사`),
      this.dropped && `${this.dropped}개 이미 있어 원본만 삭제`,
      this.replaced && `${this.replaced}개 덮어씀`,
      this.present && `${this.present}개 이미 있음`,
      this.failed && `${this.failed}개 실패 (${[...this.reasons].join(", ")})`,
    ].filter(Boolean).join(", ");
  }
}
