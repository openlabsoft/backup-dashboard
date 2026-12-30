import { type RefObject, useEffect, useEffectEvent } from "react";
import { inUse } from "./folds";

// Only fields already in this form when it opens. A later edit or a newly added field is not an opening.
const OPEN = "check-on-open";
export function useOpeningChecks(form: RefObject<HTMLFormElement | null>, job: string, open = true) {
  useEffect(() => {
    if (!open) return;
    // Wait for the fields and their guards to settle. StrictMode cancels the first pass.
    const timer = setTimeout(() => form.current?.dispatchEvent(new CustomEvent(OPEN, { detail: job })));
    return () => clearTimeout(timer);
  }, [form, job, open]);
}

export function useOpeningCheck(field: RefObject<HTMLInputElement | HTMLSelectElement | null>, run: (job: string) => void) {
  const start = useEffectEvent(run);
  useEffect(() => {
    const element = field.current, form = element?.form;
    if (!form || !element) return;
    const check = (event: Event) => {
      if (inUse(element)) start((event as CustomEvent<string>).detail);
    };
    form.addEventListener(OPEN, check);
    return () => form.removeEventListener(OPEN, check);
  }, [field]);
}
