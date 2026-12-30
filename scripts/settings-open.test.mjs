// After npm run build, run node --test scripts/settings-open.test.mjs with playwright-core and Chrome.
// No server is started. Every request, including the live inventory, stays inside the browser fixture.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";

const { chromium } = createRequire(import.meta.url)("playwright-core");
const origin = "http://127.0.0.1:3112";
const pc = { id: "", name: "Home", online: true, system: "windows", count: 0, bad: 0, busy: 0, ok: 0, next: null };
const other = { ...pc, id: "testpc", name: "Remote" };
const drive = { folder: "https://drive.google.com/drive/folders/demo", clientId: "demo", hasSecret: true, connection: "none" };
const depot = { id: "store123", dest: "C:/shared", title: "Shared", copy: false, lacks: "", uses: [] };
const depots = {
  "": [depot, { ...depot, id: "cloud123", dest: "", drive }],
  testpc: [{ ...depot, pc: other.id, id: "store456", copy: true }, { ...depot, id: "remote01", pc: other.id, dest: "", drive }],
};
const base = { pc: "", name: "Test", dest: "D:/test", source: "C:/demo", address: "", enabled: true, days: 1,
  type: "folder", status: "ok", log: [], keep: 10, copies: [], method: "zip", draft: true };
const cases = [
  [{ tempDir: "C:/temp" }, "folder save save"],
  [{ type: "gitea", method: "dump", program: "gitea.exe", configFile: "ini", service: "gitea", healthUrl: "https://fake.test", drive, dest: "" }, "program gitea file service health client client drive"],
  [{ type: "perforce", method: "checkpoint", address: "test:1666", program: "p4d.exe", pc: other.id }, "address p4d perforce save"],
  [{ type: "mysql", tools: "tools", via: "local", method: "dump" }, "remote save"],
  [{ type: "docker", via: "docker", container: "demo" }, "remote save"],
  [{ type: "jenkins", service: "jenkins" }, "jenkins service save"],
  [{ more: [{ id: "extra123", dest: "extra" }, { id: "another1", dest: "", drive }] }, "folder save extra123/save another1/client another1/client another1/drive"],
  [{ depot: { id: depot.id, sub: "mine" }, dest: "C:/shared/mine" }, "folder save"],
  [{ pc: other.id, dest: "", drive, depot: { id: "remote01", sub: "mine" } }, "folder drive"],
  [{ draft: false }, "folder save"],
  [{ id: "virtual-42" }, "folder save"],
];

test("settings and shared stores check active fields once per opening", async (t) => {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "ko-KR", viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(5000);
  const errors = [], calls = [];
  let live, release, pending, virtual = false;
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("popup", () => errors.push("unexpected popup"));
  await page.addInitScript(() => {
    localStorage.setItem("backup-pc-view", "all");
    for (const tour of ["hello", "start", "card"]) localStorage.setItem("backup-tour-" + tour, "yes");
  });
  await page.context().route("**/*", async (route) => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname;
    if (url.origin !== origin) return route.abort();
    if (!path.startsWith("/api/")) {
      const file = new URL("../dist/web" + (path === "/" ? "/index.html" : path), import.meta.url);
      return route.fulfill({ path: fileURLToPath(file) });
    }
    if (virtual && path.includes("/api/check")) errors.push(path);
    if (request.method() !== "GET" && !path.includes("/api/check")) errors.push(request.method() + " " + path);
    if (path.endsWith("/api/check")) {
      const data = request.postDataJSON();
      if (data.open || data.again) errors.push("interactive check");
      if (data.preview) {
        calls.push({ path, ...data });
        await pending;
        if (data.use === "drive") return route.fulfill({ status: 400, json: { error: "연결 필요" } });
      }
    }
    const json = {
      "/api/login": { me: { name: "TEST", level: "admin", system: "windows", here: true } },
      "/api/settings/dev": { on: false },
      "/api/version": { number: 680, commits: [], behind: 0, every: 60000, started: Date.now() },
    }[path] ?? { message: "정상", found: [], git: 0, svn: 0, itself: false };
    return route.fulfill({ json });
  });
  const send = (at, jobs) => live.send(JSON.stringify({ at, pcs: { list: [pc, other], bosses: [] }, jobs, depots, acts: [], trash: [] }));
  await page.routeWebSocket("**/api/live**", (ws) => { live = ws; send(1, []); });
  await page.goto(origin);
  await page.getByText("공용 저장소 설정", { exact: true }).first().waitFor();

  async function verify(scope, button, id, owner, expected) {
    calls.length = 0;
    pending = new Promise((resolve) => { release = resolve; });
    const uses = expected.split(" ").sort();
    const status = scope.locator("button[data-test] ~ [role=status], label > [role=status]");
    const measure = () => scope.evaluate((node) => [node.offsetHeight, ...Array.from(node.querySelectorAll("input, select, button[data-test]"), (e) => [e.offsetTop, e.offsetLeft, e.offsetWidth])]);
    await button.click();
    await status.filter({ hasText: "확인 중" }).first().waitFor({ state: "attached" });
    assert.equal(await status.filter({ hasText: "확인 중" }).count(), uses.length, id);
    if (!virtual) await page.waitForTimeout(500);
    const before = await measure();
    release();
    await status.filter({ hasText: "확인 중" }).first().waitFor({ state: "detached" });
    await page.waitForTimeout(350);
    const results = (await status.allTextContents()).filter(Boolean).sort();
    assert.deepEqual(results, uses.map((use) => use.endsWith("drive") ? "연결 필요" : "정상").sort(), id);
    if (!virtual) assert.deepEqual(await measure(), before, id + " layout");
    for (const c of calls) {
      assert.equal(c.path, owner ? "/api/pc/" + owner + "/api/check" : "/api/check");
      assert.equal(c.job, id);
    }
    assert.deepEqual(calls.map((c) => (c.place && !id.startsWith("depot-") ? c.place + "/" : "") + c.use).sort(), virtual ? [] : uses, id);
    assert.deepEqual(errors, []);
  }

  for (const [i, [fields, expected]] of cases.entries()) {
    const job = { ...base, id: "fake" + i, ...fields };
    virtual = job.id.startsWith("virtual-");
    send(i + 2, [job]);
    const card = page.locator("#" + job.id);
    for (let n = 0; n < (i === 0 ? 2 : 1); n++) {
      const form = card.locator("form");
      await verify(form, card.locator("[data-settings]"), job.id, job.pc, expected);
      await form.locator("[data-close]").click();
      await form.waitFor({ state: "detached" });
    }
  }
  virtual = false;
  await page.getByText("공용 저장소 설정", { exact: true }).first().click();
  for (const [id, owner, expected] of [["store123", "", "save"], ["store456", other.id, "save"], ["cloud123", "", "client client drive"]]) {
    const card = page.locator('[data-place="' + id + '"]'), toggle = card.locator("header button[data-arrow]").last();
    for (let n = 0; n < 2; n++) {
      await verify(card, toggle, "depot-" + id, owner, expected);
      await toggle.click();
      await page.waitForTimeout(400);
    }
  }
});
