import { useId, useLayoutEffect, useRef } from "react";
import { explain } from "./explain";

const locks = new WeakMap<HTMLElement, number>();

// Lock only the fields. Buttons stay focusable, including in dynamically added sections.
export default function Guard({ reason, busy, children }: { busy?: boolean; reason?: string | false; children: React.ReactNode }) {
  const description = useId();
  const group = useRef<HTMLDivElement>(null);
  const locked = !!reason;
  useLayoutEffect(() => {
    const root = group.current;
    if (!root || !locked) return;
    const fields = new Set<HTMLElement>();
    const buttons = new Set<HTMLButtonElement>();
    const lock = () => {
      for (const button of root.querySelectorAll("button")) {
        if (buttons.has(button)) continue;
        buttons.add(button);
        button.setAttribute("aria-describedby", [button.getAttribute("aria-describedby"), description].filter(Boolean).join(" "));
      }
      for (const field of root.querySelectorAll<HTMLElement>("input, select, textarea")) {
        if (fields.has(field) || (field.inert && !locks.has(field))) continue;
        fields.add(field);
        locks.set(field, (locks.get(field) ?? 0) + 1);
        field.inert = true;
      }
    };
    lock();
    const observer = new MutationObserver(lock);
    observer.observe(root, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      for (const button of buttons) {
        const ids = button.getAttribute("aria-describedby")?.split(" ").filter((id) => id !== description).join(" ");
        if (ids) button.setAttribute("aria-describedby", ids);
        else button.removeAttribute("aria-describedby");
      }
      for (const field of fields) {
        const remaining = locks.get(field)! - 1;
        if (remaining) locks.set(field, remaining);
        else {
          locks.delete(field);
          field.inert = false;
        }
      }
    };
  }, [locked, description]);
  return (
    <div ref={group} style={{ display: "contents" }} data-guard={reason ? (busy ? "busy" : "unavailable") : undefined}
      onClickCapture={(e) => {
        if (!reason) return;
        e.preventDefault();
        e.stopPropagation();
        const target = e.target as HTMLElement;
        explain(target.closest<HTMLElement>("button, label") ?? target, reason);
      }}>
      {children}
      {reason && <span hidden id={description}>{reason}</span>}
    </div>
  );
}
