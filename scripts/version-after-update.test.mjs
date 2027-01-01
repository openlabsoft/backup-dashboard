// After npm run build. No server is started: the page is told by a fixture that the program updates itself, ends and is back.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";

const { chromium } = createRequire(import.meta.url)("playwright-core");
const origin = "http://127.0.0.1:3113";
const pc = { id: "", name: "Home", online: true, system: "windows", count: 0, bad: 0, busy: 0, ok: 0, next: null };
const old = { number: 10, commits: ["Version 11: new"], behind: 1, every: 60000, started: 1, failed: null };

// ends: whether the program started anew; otherwise the update did not come to it.
for (const ends of [true, false]) test(`the button to update ${ends ? "does not come back after an update" : "is back when an update failed"}`, async (t) => {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "ko-KR", viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(5000);
  let version = old, slow = 0, loads = 0, live;
  await page.addInitScript(() => {
    for (const tour of ["hello", "start", "card"]) localStorage.setItem("backup-tour-" + tour, "yes");
    // Every look of the button that somebody could see.
    const seen = JSON.parse(sessionStorage.getItem("seen") ?? "[]"), look = () => {
      const button = [...document.querySelectorAll("button")].find((b) => /^버전/.test(b.textContent.trim()));
      const now = !button ? "none" : button.ariaLabel === "버전업 중" ? "wheel" : /^버전업/.test(button.textContent) ? "update" : "version";
      if (seen.at(-1) !== now) { seen.push(now); sessionStorage.setItem("seen", JSON.stringify(seen)); }
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await page.context().route("**/*", async (route) => {
    const url = new URL(route.request().url()), path = url.pathname;
    if (url.origin !== origin) return route.abort();
    if (path === "/") loads++;
    if (!path.startsWith("/api/")) return route.fulfill({ path: fileURLToPath(new URL("../dist/web" + (path === "/" ? "/index.html" : path), import.meta.url)) });
    if (path === "/api/version") {
      const answer = version;
      if (!answer) return route.abort();
      await new Promise((done) => setTimeout(done, slow)); // the repository is asked first
      return route.fulfill({ json: answer }).catch(() => {});
    }
    const json = { "/api/login": { me: { name: "TEST", level: "admin", system: "windows", here: true } }, "/api/settings/dev": { on: false }, "/api/files/recent": { real: {}, virtual: 0 } }[path] ?? [];
    return route.fulfill({ json });
  });
  let n = 0, going = false, up = true;
  const send = () => live.send(JSON.stringify({ at: ++n, pcs: { list: [pc], bosses: [] }, jobs: [], depots: {}, acts: [], trash: [], update: { reserve: null, going } }));
  await page.routeWebSocket("**/api/live**", (ws) => { live = ws; if (up) send(); else void ws.close(); });
  await page.goto(origin);
  const button = page.locator("button", { hasText: /^버전/ }).first();
  await button.waitFor();
  await page.evaluate(() => sessionStorage.setItem("seen", "[]"));
  going = true; send();
  await page.locator("button[aria-label='버전업 중']").waitFor();
  await page.waitForTimeout(300);
  slow = 1500;
  if (ends) {
    up = false; version = null; await live.close();
    await page.waitForTimeout(1500);
    version = { ...old, number: 11, commits: [], behind: 0, started: 2 };
    up = true;
  }
  going = false;
  if (!ends) send();
  await page.waitForFunction((want) => JSON.parse(sessionStorage.getItem("seen") ?? "[]").at(-1) === want, ends ? "version" : "update", { timeout: 15000 });
  await page.waitForTimeout(700);
  const seen = await page.evaluate(() => JSON.parse(sessionStorage.getItem("seen")));
  const after = seen.slice(seen.indexOf("wheel"));
  assert.deepEqual(after, ends ? ["wheel", "none", "version"] : ["wheel", "update"]);
  assert.equal(loads, ends ? 2 : 1);
});
