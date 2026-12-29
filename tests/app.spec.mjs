/*
 * The Start here page, driven headless against envelopes captured from live view runs
 * (tests/fixtures/view-*.json, recaptured whenever a view changes). The appliance runtime is
 * replaced by a stub that serves those envelopes; the page's own bytes are untouched.
 *
 * Any call with no fixture throws: a missing capture must fail, never pass as "no rows".
 */
import { expect, test } from "@playwright/test";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const html = readFileSync(join(root, "apps", "start-here-building.html"), "utf8");

const fixtures = {};
for (const f of readdirSync(join(here, "fixtures")).filter((f) => f.startsWith("view-") && f.endsWith(".json"))) {
  fixtures[`view:${f.slice(5, -5)}:{}`] = JSON.parse(readFileSync(join(here, "fixtures", f), "utf8"));
}
const rows = (name) => fixtures[`view:${name}:{}`].data || [];
const envelope = (name, data) => ({ ...fixtures[`view:${name}:{}`], data });
const FAILED = { status: "FAILED", outcome: "SOURCE_UNAVAILABLE", data: null, error: { message: "the world could not be read" }, warnings: [] };

/* The realms as a fresh world has them: everything came in the box, nothing is the person's own. The
 * scratch appliance these fixtures were captured on installed most of its realms by path, which the
 * world counts as the owner's work; a test about "nothing built yet" must not inherit that. */
const FRESH_REALMS = envelope("StartHereRealms", rows("StartHereRealms").map((r) => ({ ...r, userAuthored: false })));

/* The doors as a world looks before anything has connected. */
const UNCONNECTED = envelope("StartHereDoors", rows("StartHereDoors").map((d) => ({ ...d, everConnected: false, sessions: 0, firstSeenAt: null, lastSeenAt: null })));

function stub(overrides = {}, delays = {}) {
  return `window.__calls = [];
  window.embabel = (() => {
    const fx = Object.assign(${JSON.stringify(fixtures)}, ${JSON.stringify(overrides)});
    const delays = ${JSON.stringify(delays)};
    const key = (kind, id, args) => kind + ':' + id + ':' + JSON.stringify(Object.fromEntries(Object.entries(args || {}).sort()));
    const invoke = (kind) => async (id, args) => {
      const k = key(kind, id, args);
      window.__calls.push(k);
      if (delays[k]) await new Promise((r) => setTimeout(r, delays[k]));
      const env = fx[k];
      if (!env) throw new Error('NO FIXTURE for ' + k);
      return env;
    };
    const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    return { views: { invoke: invoke('view') }, lenses: { invoke: invoke('lens') }, html: { escape: esc },
             manifest: { ready: Promise.resolve(), preflight: async () => ({ ok: true }) },
             progress: { subscribe: () => () => {} }, cache: { invalidate() {}, clear() {} }, EmbabelError: Error };
  })();
  window.gateway = new Proxy({}, { get() { throw new Error('gateway must not be used by this page'); } });`;
}

/* The images beside the page, served as the appliance serves a realm's app assets. */
async function serveAssets(page) {
  await page.route(/https:\/\/app\.test\/apps\/start-here-building\/.+\.(png|webp)$/, (r) => {
    const name = new URL(r.request().url()).pathname.split("/").pop();
    r.fulfill({ status: 200, contentType: name.endsWith(".png") ? "image/png" : "image/webp", body: readFileSync(join(root, "apps", name)) });
  });
}

/* Serve the page's real HTML with the two runtime scripts replaced by the stub; navigate, never setContent.
 * https, because the clipboard the copy buttons use exists only in a secure context, as it does on a real appliance. */
async function open(page, overrides = {}, delays = {}) {
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  const doc = html
    .replace('<script src="/api/v1/apps-runtime/v1/embabel.js"></script>', `<script>${stub(overrides, delays)}</script>`)
    .replace('<script src="/api/v1/apps-runtime/gateway.js"></script>', "")
    .replace('<link rel="stylesheet" href="/api/v1/apps-runtime/v1/theme.css">', "");
  await page.route("https://app.test/apps/start-here-building/start-here-building.html", (r) => r.fulfill({ status: 200, contentType: "text/html", body: doc }));
  await serveAssets(page);
  await page.goto("https://app.test/apps/start-here-building/start-here-building.html");
  await page.waitForSelector("#asof:not(:empty)");
  return errors;
}

test("a connected world, nothing built: three steps ticked, prompts from the installed realms, no console errors", async ({ page }) => {
  const errors = await open(page, { "view:StartHereRealms:{}": FRESH_REALMS });
  await expect(page.locator("#doors .chip.good")).toHaveCount(2);
  await expect(page.locator("#progress .p.done")).toHaveCount(3);
  await expect(page.locator("#step1")).toHaveClass(/done/);
  await expect(page.locator("#orb")).toHaveClass(/connected/);
  await expect(page.locator("#orb")).not.toHaveClass(/built/);
  const installed = rows("StartHereRealms").filter((r) => r.installed && r.name !== "start-here-building" && r.name !== "scope");
  await expect(page.locator("#prompts .prompt")).toHaveCount(4);
  await expect(page.locator("#prompts .prompt").first()).toContainText("start-here-building skill");
  await expect(page.locator("#prompts-more .prompt")).toHaveCount(installed.filter((r) => r.description).length);
  for (const r of installed.slice(0, 3)) await expect(page.locator("#prompts-more .prompt", { hasText: `the ${r.name} realm` })).toHaveCount(1);
  const waiting = rows("StartHereWaiting");
  await expect(page.locator("#waiting tbody tr")).toHaveCount(waiting.length);
  for (const w of waiting) await expect(page.locator("#waiting tbody tr", { hasText: w.api })).toContainText(w.unlockedBy);
  expect(errors).toEqual([]);
});

test("the registration commands name this origin's code door, never a token, and are not copyable until they have one", async ({ page }) => {
  await page.addInitScript(() => { window.__opened = []; window.open = (url) => { window.__opened.push(String(url)); return null; }; });
  await open(page);
  const cmd = await page.locator("#cmd-claude").innerText();
  expect(cmd).toContain("claude mcp add --transport http --scope user embabel https://app.test/mcp/code");
  expect(cmd).toContain("<your token>");
  expect(cmd).not.toMatch(/Bearer [A-Za-z0-9_-]{20,}/);
  // A placeholder command offers the page that fills the token in, not Copy.
  await expect(page.locator("#cmd-claude .copy")).toHaveText("Get it with your token");
  // Connected, step 2 is folded to its heading; Show opens it.
  await expect(page.locator("#cmd-claude")).toBeHidden();
  await page.locator("#step2 .unfold").click();
  await expect(page.locator("#cmd-claude")).toBeVisible();
  // One agent's settings show at a time; every one names this origin's door.
  await expect(page.locator("#step2 .agent.shown")).toHaveAttribute("data-agent", "claude");
  for (const [tab, id] of [["vscode", "cmd-vscode"], ["copilot", "cmd-copilot"], ["cursor", "cmd-cursor"], ["any", "cmd-any"], ["desktop", "cmd-desktop"]]) {
    await page.locator(`#agent-tabs button[data-agent="${tab}"]`).click();
    await expect(page.locator(`#step2 .agent[data-agent="${tab}"]`)).toBeVisible();
    expect(await page.locator(`#${id}`).innerText(), id).toContain("https://app.test/mcp");
  }
  // The works-with line under step 1 picks the same tab.
  await page.locator("#step1 .unfold").click();
  await page.locator('#works-with button[data-pick="codex"]').click();
  await expect(page.locator("#step2 .agent.shown")).toHaveAttribute("data-agent", "codex");
  await page.locator('#agent-tabs button[data-agent="claude"]').click();
  expect(await page.locator("#cmd-desktop").innerText()).toContain("https://app.test/mcp\"");
  await expect(page.locator("#cmd-cursor .copy")).toHaveText("Get it with your token");
  await expect(page.locator("#cmd-copilot .copy")).toHaveText("Get it with your token");
  // Outside the console, the token button opens the console's settings in another tab and this page stays.
  await page.locator("#cmd-claude .copy").click();
  expect(await page.evaluate(() => window.__opened)).toEqual(["/ui/#settings/agents"]);
  await expect(page.locator("#step1")).toBeVisible();
});

test("inside the console, console places are asked for as app links, not navigated to", async ({ page }) => {
  // The page in a frame: its parent hears the request. Here the parent is the test's own document.
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  const doc = html
    .replace('<script src="/api/v1/apps-runtime/v1/embabel.js"></script>', `<script>${stub()}</script>`)
    .replace('<script src="/api/v1/apps-runtime/gateway.js"></script>', "")
    .replace('<link rel="stylesheet" href="/api/v1/apps-runtime/v1/theme.css">', "");
  await page.route("https://app.test/apps/start-here-building/start-here-building.html", (r) => r.fulfill({ status: 200, contentType: "text/html", body: doc }));
  await serveAssets(page);
  await page.route("https://app.test/host.html", (r) => r.fulfill({ status: 200, contentType: "text/html", body: `<!DOCTYPE html><html><body><script>window.__asked = []; addEventListener('message', (e) => window.__asked.push(e.data));</script><iframe id="app" src="/apps/start-here-building/start-here-building.html" style="width:1200px;height:800px"></iframe></body></html>` }));
  await page.goto("https://app.test/host.html");
  const frame = page.frameLocator("#app");
  await frame.locator("#asof:not(:empty)").waitFor();
  await frame.locator("#step2 .unfold").click();
  await frame.locator('#step2 a[data-console="settings/agents"]').first().click();
  await expect.poll(() => page.evaluate(() => window.__asked)).toEqual([{ type: "worlds-open", url: "app://host/settings#agents" }]);
  await expect(frame.locator("#step1")).toBeVisible();
  expect(errors).toEqual([]);
});

test("the OS tabs switch the install commands", async ({ page }) => {
  await open(page);
  await page.locator("#step1 .unfold").click();
  await page.locator('#os-tabs button[data-os="win"]').click();
  await expect(page.locator('.cmd[data-os="win"]').first()).toBeVisible();
  await expect(page.locator('.cmd[data-os="mac"]').first()).toBeHidden();
  expect(await page.locator('.cmd[data-os="win"]').first().innerText()).toContain("irm https://claude.ai/install.ps1");
  await page.locator('#os-tabs button[data-os="mac"]').click();
  expect(await page.locator('.cmd[data-os="mac"]').first().innerText()).toContain("curl -fsSL https://claude.ai/install.sh");
});

test("nothing connected yet: steps open, the page watches the code door and notices the handshake", async ({ page }) => {
  await page.clock.install();
  const errors = await open(page, { "view:StartHereDoors:{}": UNCONNECTED, "view:StartHereRealms:{}": FRESH_REALMS });
  await expect(page.locator("#doors .chip.warn")).toHaveCount(2);
  await expect(page.locator("#orb")).not.toHaveClass(/connected/);
  await expect(page.locator("#progress .p.now")).toHaveText(/Get a coding agent/);
  await expect(page.locator("#doors .pulse")).toHaveCount(1);
  const before = await page.evaluate(() => window.__calls.filter((c) => c.startsWith("view:StartHereDoors")).length);
  // The person is on the install command's Copy, the default action, when the agent connects.
  const install = page.locator('#step1 .cmd[data-os="mac"]').first().locator(".copy");
  await expect(install).toHaveClass(/primary/);
  await install.focus();
  // The agent connects: the next read says so, and the watching stops.
  await page.evaluate((connected) => { window.embabel.__set = connected; }, envelope("StartHereDoors", rows("StartHereDoors")));
  await page.evaluate(() => {
    const real = window.embabel.views.invoke;
    window.embabel.views.invoke = async (id, args) => (id === "StartHereDoors" && window.embabel.__set) ? (window.__calls.push("view:StartHereDoors:{}"), window.embabel.__set) : real(id, args);
  });
  await page.clock.runFor(9000);
  await expect(page.locator("#doors .chip.good")).toHaveCount(2);
  await expect(page.locator("#progress .p.done")).toHaveCount(3);
  // Step 1 folds under the focus: the focus goes to its Show, and the one default action moves to the first prompt.
  await expect(install).toBeHidden();
  await expect(page.locator("#step1 .unfold")).toBeFocused();
  await expect(page.locator(".primary")).toHaveCount(1);
  await expect(page.locator("#prompts .prompt").first().locator(".copy")).toHaveClass(/primary/);
  const after = await page.evaluate(() => window.__calls.filter((c) => c.startsWith("view:StartHereDoors")).length);
  expect(after).toBeGreaterThan(before);
  await page.clock.runFor(30000);
  const settled = await page.evaluate(() => window.__calls.filter((c) => c.startsWith("view:StartHereDoors")).length);
  expect(settled).toBe(after);
  expect(errors).toEqual([]);
});

test("a step folding elsewhere leaves the focus where the person is", async ({ page }) => {
  await page.clock.install();
  await open(page, { "view:StartHereDoors:{}": UNCONNECTED, "view:StartHereRealms:{}": FRESH_REALMS });
  const prompt = page.locator("#prompts .prompt").first().locator(".copy");
  await prompt.focus();
  await page.evaluate((connected) => {
    const real = window.embabel.views.invoke;
    window.embabel.views.invoke = async (id, args) => id === "StartHereDoors" ? connected : real(id, args);
  }, envelope("StartHereDoors", rows("StartHereDoors")));
  await page.clock.runFor(9000);
  await expect(page.locator("#step1")).toHaveClass(/done/);
  await expect(page.locator("#step1 .why")).toBeHidden();
  await expect(prompt).toBeFocused();
});

test("empty cases are said, not blank", async ({ page }) => {
  await open(page, { "view:StartHereWaiting:{}": envelope("StartHereWaiting", []), "view:StartHereBuilt:{}": envelope("StartHereBuilt", []), "view:StartHereRealms:{}": FRESH_REALMS });
  await expect(page.locator("#waiting-none")).toContainText("nothing is waiting for a key");
  await expect(page.locator("#built")).toContainText("Nothing of yours yet");
});

test("something built: the last step ticks and the thing is listed", async ({ page }) => {
  await open(page, { "view:StartHereRealms:{}": FRESH_REALMS, "view:StartHereBuilt:{}": envelope("StartHereBuilt", [{ kind: "view", name: "MyOverdue", description: "Invoices past due. Mine." }]) });
  await expect(page.locator("#progress .p.done")).toHaveCount(4);
  await expect(page.locator("#built tbody tr", { hasText: "MyOverdue" })).toContainText("Invoices past due");
  await expect(page.locator("#built")).toContainText("This world is yours now");
});

test("a realm the person built counts too, and this realm never does", async ({ page }) => {
  const mine = rows("StartHereRealms").map((r) => ({ ...r, userAuthored: r.name === "paperless" || r.name === "start-here-building" || r.name === "scope" }));
  await open(page, { "view:StartHereRealms:{}": envelope("StartHereRealms", mine) });
  await expect(page.locator("#progress .p.done")).toHaveCount(4);
  await expect(page.locator("#built tbody tr")).toHaveCount(1);
  await expect(page.locator("#built tbody tr")).toContainText("paperless");
});

test("a failed view says so where its panel is, and the rest of the page still renders", async ({ page }) => {
  await open(page, { "view:StartHereWaiting:{}": FAILED });
  await expect(page.locator("#waiting .state.err")).toContainText("StartHereWaiting did not answer");
  await expect(page.locator("#banners .state.err")).toContainText("StartHereWaiting");
  await expect(page.locator("#prompts .prompt")).toHaveCount(4);
  await expect(page.locator("#doors .chip.good")).toHaveCount(2);
});

test("copying a command works while a slow read is still in flight", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await open(page, {}, { "view:StartHereRealms:{}": 2500 });
  await expect(page.locator("#prompts .prompt")).toHaveCount(0);
  await expect(page.locator("#step1")).toHaveClass(/done/);
  await page.locator("#step1 .unfold").click();
  const install = page.locator('.cmd[data-os="mac"]').first();
  await install.locator(".copy").click();
  await expect(install.locator(".copy")).toHaveText("Copied");
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toBe("curl -fsSL https://claude.ai/install.sh | bash");
  // A multi-line block copies exactly what it shows: every line break and indent, nothing of its Copy.
  await page.locator("#step2 .unfold").click();
  await page.locator('#agent-tabs button[data-agent="vscode"]').click();
  await page.locator("#cmd-vscode .copy").click();
  const vscode = await page.evaluate(() => navigator.clipboard.readText());
  expect(vscode).toBe(await page.locator("#cmd-vscode .code").textContent());
  expect(vscode).toContain('{\n  "servers": {\n    "embabel": {\n      "type": "http",\n      "url": "https://app.test/mcp/code",');
  expect(vscode).not.toContain("Copy");
  // The placeholder command keeps its line continuation as shown.
  await page.locator('#agent-tabs button[data-agent="claude"]').click();
  expect(await page.locator("#cmd-claude .code").textContent()).toContain("https://app.test/mcp/code \\\n  --header \"Authorization: Bearer <your token>\"");
  await expect(page.locator("#prompts .prompt")).toHaveCount(4, { timeout: 5000 });
});

test("how it works shows every view's Cypher, and the badge is visible", async ({ page }) => {
  await open(page);
  const badge = page.locator("#embabel-badge");
  await expect(badge).toBeVisible();
  await expect(badge).toContainText("Embabel Worlds");
  expect(await badge.locator("a").getAttribute("href")).toBe("https://worlds.embabel.com");
  const box = await badge.boundingBox();
  const viewport = page.viewportSize();
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 1);
  await expect(page.locator("#how-it-works")).toBeHidden();
  await page.locator('footer a[href="#how-it-works"]').click();
  await expect(page.locator("#how-it-works")).toBeVisible();
  for (const name of ["StartHereDoors", "StartHereRealms", "StartHereWaiting", "StartHereBuilt"]) {
    await expect(page.locator("#cypher h4", { hasText: name })).toHaveCount(1);
  }
  expect(await page.locator("#cypher pre").first().innerText()).toContain("MATCH (me:AssistantUser)-[:HAS_CONFIG]->(d:ConfigMcpDoor)");
});

test("one clear next step: finished steps fold, and one default action follows the step that is next", async ({ page }) => {
  // Nothing connected: step 1 is next, open, and its first install command's Copy is the one default action.
  await open(page, { "view:StartHereDoors:{}": UNCONNECTED, "view:StartHereRealms:{}": FRESH_REALMS });
  await expect(page.locator(".primary")).toHaveCount(1);
  await expect(page.locator('#step1 .cmd[data-os="mac"]').first().locator(".copy")).toHaveClass(/primary/);
  await expect(page.locator("#step1 .unfold")).toBeHidden();
  await page.locator('#os-tabs button[data-os="win"]').click();
  await expect(page.locator(".primary")).toHaveCount(1);
  await expect(page.locator('#step1 .cmd[data-os="win"]').first().locator(".copy")).toHaveClass(/primary/);
  // The keys waiting are folded behind one line, with the table and the way to Settings inside.
  await expect(page.locator("#waiting-more summary")).toHaveText(`${rows("StartHereWaiting").length} integrations waiting for a key`);
  await expect(page.locator("#waiting table")).toBeHidden();
  await page.locator("#waiting-more summary").click();
  await expect(page.locator("#waiting table")).toBeVisible();
  await expect(page.locator('#waiting a[data-console="settings/keys"]')).toBeVisible();
});

test("connected: steps 1 to 3 fold to their headings, Show brings one back, and the first prompt is the default action", async ({ page }) => {
  await open(page, { "view:StartHereRealms:{}": FRESH_REALMS });
  for (const n of [1, 2, 3]) {
    await expect(page.locator(`#step${n} h2`)).toBeVisible();
    await expect(page.locator(`#step${n} .done-mark`)).toBeVisible();
    await expect(page.locator(`#step${n} .why`)).toBeHidden();
  }
  await expect(page.locator("#step4 .why")).toBeVisible();
  await expect(page.locator(".primary")).toHaveCount(1);
  await expect(page.locator("#prompts .prompt").first().locator(".copy")).toHaveClass(/primary/);
  const show = page.locator("#step3 .unfold");
  await expect(show).toHaveAttribute("aria-expanded", "false");
  // Each Show says which step it opens, so four of them are not four buttons named alike.
  await expect(page.getByRole("button", { name: "Show step 1, Get a coding agent", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Show step 2, Point it at this world", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Show", exact: true })).toHaveCount(0);
  await expect(show).toHaveAccessibleName("Show step 3, Say hello");
  await show.click();
  await expect(page.locator("#step3 .why")).toBeVisible();
  await expect(show).toHaveText("Hide");
  await expect(show).toHaveAccessibleName("Hide step 3, Say hello");
  await expect(show).toHaveAttribute("aria-expanded", "true");
  await show.click();
  await expect(page.locator("#step3 .why")).toBeHidden();
  // By keyboard too: the button keeps the focus, with a ring, and says what it will do.
  await show.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#step3 .why")).toBeVisible();
  await expect(show).toBeFocused();
  await expect(show).toHaveAttribute("aria-expanded", "true");
  expect(await show.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("solid");
  await page.keyboard.press("Space");
  await expect(show).toHaveAttribute("aria-expanded", "false");
  await expect(show).toHaveAccessibleName("Show step 3, Say hello");
  await expect(page.locator("#step4 .done-mark")).toBeHidden();
});

test("everything done: every step folded and no default action left", async ({ page }) => {
  await open(page, { "view:StartHereRealms:{}": FRESH_REALMS, "view:StartHereBuilt:{}": envelope("StartHereBuilt", [{ kind: "view", name: "MyOverdue", description: "Invoices past due. Mine." }]) });
  await expect(page.locator("#prompts .prompt")).toHaveCount(4);
  for (const n of [1, 2, 3, 4]) await expect(page.locator(`#step${n} .done-mark`)).toBeVisible();
  await expect(page.locator("#step4 .why")).toBeHidden();
  await expect(page.locator(".primary")).toHaveCount(0);
  await expect(page.locator("#built")).toBeVisible();
});

test("a command keeps its lines whole and scrolls sideways, with Copy beside it", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 700 });
  await open(page, { "view:StartHereDoors:{}": UNCONNECTED, "view:StartHereRealms:{}": FRESH_REALMS });
  const codex = page.locator('#step1 .cmd[data-os="mac"]').nth(1);
  expect(await codex.locator(".code").evaluate((el) => getComputedStyle(el).whiteSpace)).toBe("pre");
  // It really scrolls, and so it takes the keyboard: focused, the arrows scroll it.
  expect(await codex.locator(".code").evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  await expect(codex.locator(".code")).toHaveAttribute("tabindex", "0");
  // A name needs a role to hang on: a plain span cannot be named.
  await expect(codex.locator(".code")).toHaveRole("group");
  await expect(codex.locator(".code")).toHaveAccessibleName("Code, scrolls sideways");
  await codex.locator(".code").focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => codex.locator(".code").evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  const block = await codex.boundingBox(); const copy = await codex.locator(".copy").boundingBox();
  expect(copy.x + copy.width).toBeLessThanOrEqual(block.x + block.width);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  // One that fits is not a stop on the way.
  await page.locator('#os-tabs button[data-os="win"]').click();
  const fits = page.locator('#step1 .cmd[data-os="win"]').first().locator(".code");
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); // the observer has seen it shown
  expect(await fits.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await expect(fits).not.toHaveAttribute("tabindex", /./);
  await expect(fits).not.toHaveAttribute("role", /./);
});

test("a long description is cut at a word, a word that ends at the cut stays, and one long word is cut where it is", async ({ page }) => {
  const long = (description) => ({ ...rows("StartHereRealms").find((r) => r.installed && r.description && r.name !== "scope" && r.name !== "start-here-building"), name: "zz-long", userAuthored: false, installed: true, description });
  const at = "word ".repeat(35) + "fits " + "tail ".repeat(20); // "fits" ends at character 179
  const realms = [...rows("StartHereRealms").map((r) => ({ ...r, userAuthored: false })),
    { ...long("Short and whole. Then more."), name: "zz-short" }, { ...long(at), name: "zz-at" }, { ...long("x".repeat(250)), name: "zz-one" }, { ...long("A " + "y".repeat(250)), name: "zz-early" }];
  await open(page, { "view:StartHereRealms:{}": envelope("StartHereRealms", realms) });
  const why = (name) => page.locator("#prompts-more .prompt", { hasText: `the ${name} realm` }).locator("small");
  await expect(why("zz-short")).toHaveText("Short and whole.");
  await expect(why("zz-at")).toHaveText("word ".repeat(35) + "fits…");
  await expect(why("zz-one")).toHaveText("x".repeat(179) + "…");
  await expect(why("zz-early")).toHaveText("A " + "y".repeat(177) + "…");
});
