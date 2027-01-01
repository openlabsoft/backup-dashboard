// After npm run build. No server is started and nothing is moved: the page is told by a fixture how it went.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";

const { chromium } = createRequire(import.meta.url)("playwright-core");
const origin = "http://127.0.0.1:3114";
const pc = { id: "", name: "Home", online: true, system: "windows", count: 1, bad: 0, busy: 0, ok: 1, next: null };
const base = { id: "sample01", pc: "", name: "Test", dest: "D:\\first", source: "C:\\demo", tempDir: "C:\\temp", address: "", enabled: true, days: 1, time: "02:00", type: "folder", status: "ok", log: [], keep: 10, copies: [], method: "zip", next: null };
const google = { clientId: "demo", folder: "https://drive.google.com/drive/folders/demo", hasSecret: true };

test("the window to change a place closes when it is done", async (t) => {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "ko-KR", viewport: { width: 1280, height: 1000 } });
  page.setDefaultTimeout(6000);
  let live, n = 0, job = base, answer = () => ({ ok: true });
  const sent = [];
  await page.addInitScript(() => { for (const tour of ["hello", "start", "card"]) localStorage.setItem("backup-tour-" + tour, "yes"); });
  await page.context().route("**/*", async (route) => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname;
    if (url.origin !== origin) return route.abort();
    if (!path.startsWith("/api/")) return route.fulfill({ path: fileURLToPath(new URL("../dist/web" + (path === "/" ? "/index.html" : path), import.meta.url)) });
    if (path.endsWith("/place")) {
      sent.push(request.postDataJSON());
      try { return route.fulfill({ json: answer() }); } catch (e) { return route.fulfill({ status: 400, json: { error: e.message } }); }
    }
    const json = { "/api/login": { me: { name: "TEST", level: "admin", system: "windows", here: true } }, "/api/settings/dev": { on: false }, "/api/files/recent": { real: {}, virtual: 0 }, "/api/version": { number: 10, commits: [], behind: 0, every: 60000, started: 1 } }[path] ?? (path.endsWith("/takes") ? { sizes: {} } : path.includes("/check") ? { message: "정상", found: [] } : []);
    return route.fulfill({ json });
  });
  const tell = (more = {}) => { job = { ...job, ...more }; live.send(JSON.stringify({ at: ++n, pcs: { list: [pc], bosses: [] }, jobs: [job], depots: {}, acts: [], trash: [], update: { reserve: null, going: false } })); };
  await page.routeWebSocket("**/api/live**", (ws) => { live = ws; tell(); });
  await page.goto(origin);
  const opener = page.getByRole("button", { name: "위치 변경" }).first(), box = page.locator("dialog[open]");
  await page.getByText("Test", { exact: true }).first().waitFor();
  if (!await opener.isVisible()) await page.getByText("Test", { exact: true }).first().click();
  const press = box.getByRole("button", { name: "변경", exact: true }), folder = box.locator("[name=dest]"), dim = (on) => page.waitForFunction((want) => [...document.querySelectorAll("dialog[open] button")].some((b) => b.textContent.trim() === "변경" && (b.ariaDisabled === "true") === want), on);
  const way = (name) => box.locator("label", { hasText: name }).last().click();
  const open = async () => { await opener.click(); await folder.waitFor(); };
  const gone = () => page.waitForFunction(() => !document.querySelector("dialog[open]"));

  // Nothing is changed yet: it says so and sends nothing. What is typed and taken back counts as nothing.
  await open();
  await dim(true);
  await page.waitForTimeout(400);
  assert.equal(await press.evaluate((b) => getComputedStyle(b).opacity), "0.5");
  await press.click({ force: true });
  await page.getByText("지금 저장 위치와 같음").waitFor();
  await folder.fill("D:\\second");
  await dim(false);
  await folder.fill("D:\\first");
  await dim(true);
  assert.equal(sent.length, 0);

  // Without the files it is done at once. Two quick presses ask once.
  await folder.fill("D:\\second");
  await way("안 옮기기");
  answer = () => { tell({ dest: "D:\\second" }); return { ok: true }; };
  await press.dblclick();
  await gone();
  assert.equal(sent.length, 1);

  // A refusal stays to be read.
  await open();
  await dim(true);
  await folder.fill("D:\\third");
  await way("안 옮기기");
  answer = () => { throw new Error("백업 중에는 저장 위치 변경 불가"); };
  await press.click();
  await box.getByText("백업 중에는 저장 위치 변경 불가").waitFor();

  // While files go along it shows how far they are, and closes at the end.
  const copying = { kind: "move", to: "", nth: 1, of: 2, share: 0.4, waiting: false };
  for (const [text, closes] of [["백업 파일 2개 옮김. 원래 위치의 파일 일부는 삭제하지 못함: x", false], ["백업 파일 2개 옮기고 저장 위치 변경 완료", true]]) {
    await folder.fill(closes ? "D:\\fourth" : "D:\\third");
    await way("옮기기");
    await box.locator("label", { hasText: /^옮기기$/ }).click();
    answer = () => { tell({ copying }); return { ok: true }; };
    await press.click();
    await box.getByText("1 / 2").waitFor();
    tell({ dest: closes ? "D:\\fourth" : "D:\\third", copying: { ...copying, ended: { good: true, text, at: new Date(2027, 0, 1, 0, closes ? 2 : 1).toISOString() } } });
    if (closes) await gone();
    else { await box.getByText("삭제하지 못함").first().waitFor(); await dim(true); }
  }

  // Opened again, what ended before does not close it.
  await open();
  await page.waitForTimeout(300);
  assert.equal(await box.count(), 1);

  // A cloud that is not signed in to yet stays, to sign in there.
  for (const connection of ["none", "ok"]) {
    job = { ...base, drive: undefined, copying: undefined, dest: "D:\\" + connection };
    await page.reload();
    await page.getByText("Test", { exact: true }).first().waitFor();
    if (!await opener.isVisible()) await page.getByText("Test", { exact: true }).first().click();
    await open();
    await box.locator("[name=storage]").first().evaluate((field) => { const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value").set; set.call(field, "drive"); field.dispatchEvent(new Event("change", { bubbles: true })); });
    await box.locator("[name=driveFolder]").fill(google.folder);
    await box.locator("[name=clientId]").fill("demo");
    await box.locator("[name=clientSecret]").fill("fake");
    answer = () => { tell({ dest: "", drive: { ...google, connection } }); return { ok: true }; };
    await press.click();
    if (connection === "ok") await gone();
    else { await box.getByText("저장 위치 변경 완료").waitFor(); await page.waitForTimeout(300); assert.equal(await box.count(), 1); }
  }
});
