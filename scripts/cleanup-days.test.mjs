// Run after npm run build. No network, dashboard server, real PC or backup directory is used.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";

const { chromium } = createRequire(import.meta.url)("playwright-core");

test("old year values never become days and a legacy PC prevents confirmation", async (t) => {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "ko-KR", viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(5000);
  const origin = "http://127.0.0.1:3112";
  const list = ["", "remote"].map((id) => ({ id, name: id || "Home", online: true, system: "windows", count: 0, bad: 0, busy: 0, ok: 0 }));
  const calls = [];
  let legacy = true;
  await page.addInitScript(() => {
    localStorage.setItem("backup-pc-view", "all");
    localStorage.setItem("years", "1");
    localStorage.setItem("retentionYears", "1");
    for (const key of ["hello", "start", "card"]) localStorage.setItem("backup-tour-" + key, "yes");
  });
  await page.routeWebSocket("**/api/live**", (ws) => ws.send(JSON.stringify({ at: 1, pcs: { list, bosses: [] }, jobs: [], acts: [], trash: [], depots: {} })));
  await page.route("**/*", (route) => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname;
    if (url.origin !== origin) return route.abort();
    if (!path.startsWith("/api/")) return route.fulfill({ path: fileURLToPath(new URL("../dist/web" + (path === "/" ? "/index.html" : path), import.meta.url)) });
    if (path.includes("/retention/")) {
      const body = req.postDataJSON(), { days, where } = body;
      if (!body.n) calls.push({ path, ...body });
      const old = legacy && path.includes("remote");
      const token = where + ":" + (days && !old ? "days:" + days + ":" : "") + "fake";
      const cards = [{ id: "fake", keep: [], remove: [{ name: "fake.zip", bytes: 4 }] }];
      return route.fulfill({ json: { token, cards, free: true, where } });
    }
    const json = {
      "/api/login": { me: { name: "TEST", level: "admin", system: "windows", here: true } },
      "/api/settings/dev": { on: false },
      "/api/version": { number: 690, commits: [], behind: 0, every: 60000, started: Date.now() },
    }[path] ?? { spots: [], others: [], cards: [], kept: [], files: [] };
    return route.fulfill({ json });
  });
  await page.goto(origin);
  const label = (text) => page.getByText(text, { exact: true });
  await label("디스크 관리").first().click();
  await label("디스크 관리").nth(1).click();
  const input = page.locator("input[name=retentionDays]").first();
  const button = page.locator("div:has(> span input[name=retentionDays]) > button").first();
  await input.waitFor();
  assert.equal(await input.inputValue(), "365");
  const size = () => input.evaluate((e) => [e.offsetWidth, e.parentElement.parentElement.nextElementSibling.offsetWidth]);
  await page.evaluate(() => document.fonts.ready);
  const width = await size();
  for (const value of ["", "0", "1.5", "-1", "36501"]) {
    await input.fill(value);
    await button.click();
    await label("1~36500 사이의 정수 필요").first().waitFor();
    assert.equal(await button.getAttribute("aria-expanded"), "false");
  }
  assert.deepEqual(calls, []);
  for (const value of ["1", "36500", "365"]) {
    await input.fill(value);
    assert.deepEqual(await size(), width);
    assert.ok(await input.evaluate((e) => e.scrollWidth <= e.clientWidth));
  }
  await button.click();
  await page.getByText(/remote: 이 PC의 프로그램 버전업 필요/).first().waitFor();
  assert.equal(await button.getAttribute("aria-expanded"), "false");
  assert.deepEqual(calls.map((c) => c.days), [365, 365]);
  legacy = false;
  await button.click();
  await page.getByRole("button", { name: "취소", exact: true }).last().click();
  assert.equal(calls.length, 4);
  assert.ok(calls.every((c) => c.path.endsWith("/preview") && c.days === 365 && !("before" in c) && !("years" in c)));
  await label("백업 파일").first().click();
  await label("파일 관리").first().click();
  await input.waitFor();
  assert.deepEqual(await page.locator("input[name=retentionDays]").evaluateAll((all) => all.map((e) => e.value)), ["365", "365"]);
});
