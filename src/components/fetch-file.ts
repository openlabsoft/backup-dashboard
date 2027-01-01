import { ask } from "./ask";
import { at } from "./me";

// A backup file for the browser that looks at this page. It saves the file by itself and streams it, however big it is.
// what: { name }, { main, place, stored } or { copyFrom, stored }, see jobs.controller.ts. begun: the browser has the address; stop breaks it off.
export type Wanted = { name: string } | { main: string; place: string; stored: string } | { copyFrom: string; stored: string };
export async function fetchFile(pc: string, job: string, what: Wanted, begun?: (stop: () => Promise<unknown>) => void, tell?: (share: number) => void) {
  const { pass } = await ask<{ pass: string }>(`/api/jobs/${job}/download`, "POST", what, pc);
  if (!pass) throw new Error("내려받기 실패");
  const url = `/api/jobs/download/${pass}`;
  // An error response must not replace the page.
  const frame = document.createElement("iframe");
  let refused = false;
  frame.hidden = true;
  frame.src = at(pc, url);
  frame.onload = () => { refused = true; }; // Attachments do not load a document.
  try {
    document.body.append(frame);
    begun?.(() => ask(`${url}/stop`, "POST"));
    const until = Date.now() + 30_000;
    for (;;) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      // The dashboard streams both local and remote downloads to the browser.
      const { state, share } = await ask<{ state: string; share?: number }>(url + "/status");
      if (state === "done") return;
      if (state !== "sending" && (state !== "waiting" || refused || Date.now() > until)) throw new Error("내려받기 실패");
      if (share) tell?.(share);
    }
  } finally {
    frame.remove();
  }
}
