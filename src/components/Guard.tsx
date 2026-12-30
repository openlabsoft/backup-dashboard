import { explain } from "./explain";

// Inactive fields keep their values. The group receives clicks instead, including on labels.
export default function Guard({ reason, children }: { reason?: string | false; children: React.ReactNode }) {
  return (
    <div style={reason ? { display: "grid", gap: "inherit", minWidth: 0 } : { display: "contents" }}
      role={reason ? "button" : undefined} tabIndex={reason ? 0 : undefined} aria-label={reason || undefined}
      onClickCapture={(e) => {
        if (!reason) return;
        e.preventDefault();
        e.stopPropagation();
        explain(e.currentTarget, reason, e);
      }}
      onKeyDown={(e) => {
        if (reason && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          explain(e.currentTarget, reason);
        }
      }}>
      <div style={{ display: "contents" }} inert={!!reason}>{children}</div>
    </div>
  );
}
