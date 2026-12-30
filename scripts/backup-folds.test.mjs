// After npm run build, run node --test scripts/backup-folds.test.mjs. No server or real inventory.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";

const { chromium } = createRequire(import.meta.url)("playwright-core");
const origin = "https://folds.invalid";
const pc = { id: "", name: "Home", online: true, system: "windows", count: 1, bad: 0, busy: 0, ok: 1, next: null };
const store = { id: "one", title: "Vault", dest: "C:/mock", copy: false, lacks: "", uses: [] };
const job = { id: "alpha", pc: "", name: "Alpha", type: "folder", method: "zip", status: "ok", enabled: true,
  dest: store.dest, source: "C:/example", days: 1, log: [], keep: 30, copies: [], count: 20, draft: false };
const remote = { ...pc, id: "late", name: "Remote" };
const second = { ...job, id: "beta", pc: remote.id, name: "Beta" };
function inventory(card) {
  const kept = Array.from({ length: 20 }, (_, i) => ({
    job: card.id, depot: store.id, place: "", spot: "test", name: card.id + i + ".zip", bytes: 1024,
    at: new Date(Date.UTC(2026, 0, 20 - i)).toISOString(),
  }));
  return { kept, checkedDepots: [store.id], spots: [{ id: "test", name: "Mock" }], cards: [], files: [], others: [] };
}

test("bulk folding survives tab and view changes, reloads, overrides and late inventory", async (t) => {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "ko-KR", viewport: { width: 1100, height: 2200 }, reducedMotion: "reduce", serviceWorkers: "block" });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    for (const tour of ["hello", "start", "card"]) localStorage.setItem("backup-tour-" + tour, "yes");
  });
  await page.context().route("**/*", async (route) => {
    const url = new URL(route.request().url()), path = url.pathname;
    if (url.origin !== origin || route.request().method() !== "GET") return route.abort();
    if (!path.startsWith("/api/")) {
      const file = new URL("../dist/web" + (path === "/" ? "/index.html" : path), import.meta.url);
      return route.fulfill({ path: fileURLToPath(file) });
    }
    const json = path.endsWith("/api/disks") ? inventory(path.includes("/pc/") ? second : job) : {
      "/api/login": { me: { name: "Mock", level: "admin", system: "windows", here: true } },
      "/api/settings/dev": { on: false },
      "/api/version": { number: 1, commits: [], behind: 0, every: 60000, started: Date.now() },
    }[path] ?? { log: [] };
    return route.fulfill({ json });
  });
  let live, late = false, at = 0;
  const send = () => live.send(JSON.stringify({
    at: ++at, pcs: { list: late ? [pc, remote] : [pc], bosses: [] }, jobs: late ? [job, second] : [job],
    depots: { "": [store], ...(late && { late: [{ ...store, title: "New vault", pc: remote.id }] }) }, acts: [], trash: [],
  }));
  await page.routeWebSocket("**/*", (ws) => { live = ws; send(); });
  const bar = page.locator("[data-sift] > button").first();
  const click = (name) => page.getByRole("button", { name, exact: true }).first().click();
  const arrow = (name) => page.locator('button[data-arrow][aria-label^="' + name + ' "]').first();
  const check = async (target, open) => {
    await target.waitFor();
    assert.equal(await target.getAttribute("aria-expanded"), String(open));
  };
  const expectBar = async (name, first = false) => {
    await bar.waitFor();
    assert.equal(await bar.getAttribute("aria-label"), name);
    assert.equal(await bar.evaluate((el) => el.matches(":first-child")), first);
    assert.equal(await bar.evaluate((el) => el.matches(":last-child")), !first);
  };

  // Observe the whole switch, including intermediate renders, before checking the final state.
  const switchViews = async (name, views) => {
    await expectBar(name);
    await bar.evaluate((button) => {
      const read = () => {
        const { x, y, width, height } = button.getBoundingClientRect();
        return [button.ariaLabel, button.querySelector('[data-now="true"]').textContent, x, y, width, height];
      };
      const before = read(), changes = [];
      const observer = new MutationObserver((records) => {
        const after = read();
        if (!button.isConnected || JSON.stringify(after) !== JSON.stringify(before) ||
            records.some(({ target }) => button.contains(target))) changes.push(after);
      });
      observer.observe(document.body, { subtree: true, attributes: true, attributeFilter: ["aria-label", "data-now"], childList: true, characterData: true });
      window.finishSwitch = () => { observer.disconnect(); return changes; };
    });
    for (const view of views) {
      await click(view);
      if (views.includes("파일별 보기")) assert.equal(await page.getByRole("button", { name: "간략히 보기", exact: true }).count(), view === "파일별 보기" ? 1 : 0);
      await expectBar(name);
    }
    assert.deepEqual(await page.evaluate(() => window.finishSwitch()), []);
  };
  const views = ["저장소별 보기", "파일별 보기", "PC별 보기", "백업 카드별 보기"];
  const eggs = page.locator("figure[data-lies] figcaption").first();
  await page.goto(origin);
  await expectBar("카드 접기", true);
  await bar.click();
  await expectBar("카드 펼치기", true);
  await click("백업 파일");
  await check(arrow("Alpha"), true);
  await switchViews("전체 접기", views);
  await bar.click();
  await switchViews("전체 펴기", views);
  await check(arrow("Alpha"), false);
  await click("저장소별 보기");
  await check(arrow("백업 저장소"), false);
  await click("파일별 보기");
  await expectBar("전체 펴기");
  const detail = arrow("alpha0.zip");
  await check(detail, false);
  const selected = async (name) => assert.equal(await page.getByRole("button", { name, exact: true }).getAttribute("aria-pressed"), "true");
  const position = await bar.boundingBox();
  await click("간략히 보기");
  await eggs.waitFor();
  assert.deepEqual(await bar.boundingBox(), position);
  await expectBar("전체 펴기");
  await bar.click();
  await selected("간략히 보기");
  await eggs.waitFor();
  await bar.click();
  await page.reload();
  await click("파일별 보기");
  await selected("간략히 보기");
  await eggs.waitFor();
  await expectBar("전체 펴기");
  await click("자세히 보기");
  await check(detail, false);
  await click("PC별 보기");
  await check(arrow("Home"), false);
  late = true;
  send();
  await check(arrow("Remote"), false);
  await click("저장소별 보기");
  await arrow("백업 저장소").click();
  await check(arrow("New vault"), false);
  await arrow("Vault").click();
  await click("백업 카드별 보기");
  await check(arrow("Beta"), false);
  await arrow("Alpha").click();
  await switchViews("전체 펴기", views);
  await check(arrow("Alpha"), true);
  await click("백업 목록");
  const card = (id) => page.locator("#" + id + " [data-arrow]").first();
  await check(card("alpha"), false);
  await check(card("beta"), false);
  await card("alpha").click();
  await expectBar("카드 펼치기", true);
  await page.reload();
  await check(card("alpha"), true);
  await check(card("beta"), false);
  await click("백업 파일");
  await check(arrow("Alpha"), true);
  await check(arrow("Beta"), false);
  await page.reload();
  await check(arrow("Alpha"), true);
  await check(arrow("Beta"), false);
  await click("저장소별 보기");
  await check(arrow("Vault"), true);
  await check(arrow("New vault"), false);
  await expectBar("전체 펴기");
  await bar.click();
  await expectBar("전체 접기");
  await check(arrow("New vault"), true);
  await click("PC별 보기");
  await check(arrow("Remote"), true);
  await click("파일별 보기");
  await expectBar("전체 접기");
  await selected("자세히 보기");
  await check(detail, true);
  await detail.click();
  await page.reload();
  await click("파일별 보기");
  await check(detail, false);
  await switchViews("전체 접기", ["백업 카드별 보기", "저장소별 보기", "파일별 보기"]);
  await check(detail, false);
  await click("간략히 보기");
  await eggs.waitFor();
  await click("자세히 보기");
  await check(detail, false);
  await bar.click();
  await selected("자세히 보기");
  await check(detail, false);
  await expectBar("전체 펴기");
  await bar.click();
  await check(detail, true);
  await expectBar("전체 접기");
  await bar.click();
  await click("백업 카드별 보기");
  await check(arrow("Alpha"), false);
  await check(arrow("Beta"), false);
  await expectBar("전체 펴기");
  await bar.click();
  await page.reload();
  await check(arrow("Beta"), true);
  await click("파일별 보기");
  await check(detail, true);
  await click("백업 목록");
  await expectBar("카드 펼치기", true);
  await bar.click();
  await expectBar("카드 접기", true);
  await bar.click();
  await check(card("alpha"), false);
  await bar.click();
  await page.reload();
  await check(card("beta"), true);
  assert.deepEqual(errors, []);
});
