// Private windows, with "Run in Private Windows" allowed. About 90 seconds:
// it waits for a real one-minute pass, then restarts Firefox.
import { spawnSync } from "node:child_process";
import { assert, checklist, freshWorkDir, KEYS, rgb, ROOT, sleep, startBrowser, toolbar, WORK } from "./driver.mjs";
import { COLORS } from "../../extension/lib/colors.js";
import { PALETTES } from "../palettes.js";

const ID = "wisdom-gate@wisdom-gate.local";
const YT = "https://www.youtube.com/";
const IG = "https://www.instagram.com/";
const SECRET = "wgprivatemarker";
const { check, finish } = checklist();
freshWorkDir();
const launch = () => startBrowser({ args: ["-profile", `${WORK}/profile`] });
const policy = (b) => b.chrome(`const p = WebExtensionPolicy.getByID("${ID}"); return p && { allowed: p.privateBrowsingAllowed, base: p.getURL("") }`);
/** What the "Run in Private Windows" switch in about:addons does. */
const allowPrivate = async (b) => {
  await b.chrome(`
    const { ExtensionPermissions } = ChromeUtils.importESModule("resource://gre/modules/ExtensionPermissions.sys.mjs");
    const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
    return (async () => {
      const addon = await AddonManager.getAddonByID("${ID}");
      await ExtensionPermissions.add("${ID}", { permissions: ["internal:privateBrowsingAllowed"], origins: [] }, WebExtensionPolicy.getByID("${ID}").extension);
      await addon.reload();
    })()`);
  return b.until("permission", async () => (await policy(b))?.allowed && policy(b));
};
/** Files in the throwaway profile that contain a text. */
const filesWith = (word) => spawnSync("grep", ["-rlaF", word, `${WORK}/profile`]).stdout.toString().split("\n").filter(Boolean);

let b = await launch();
const isGate = (url) => url.includes("/gate/gate.html?url=");
const atGate = () =>
  b.until("gate", async () => {
    const url = await b.url();
    if (!isGate(url)) throw new Error(`at ${url}`);
    return true;
  });
const at = (url) => b.until(url, async () => (await b.url()).startsWith(url), 20000);
const isPrivate = () => b.chrome(`return PrivateBrowsingUtils.isWindowPrivate(window)`);
const badge = () => b.chrome(`return document.querySelector("#wisdom-gate_wisdom-gate_local-BAP")?.getAttribute("badge") ?? ""`);
const open = async (url) => {
  await b.use(await b.newTab());
  assert(await isPrivate(), "the new tab is not private");
  await b.go(url);
  return b.tab();
};
const enter = async (preset) => {
  await b.until("quote", () => b.run(`return document.querySelector("#typing")?.checkVisibility()`));
  await b.type("#typed", (await b.run(`return [...document.querySelectorAll("blockquote")].map(q => q.textContent).join(" ")`)) + KEYS.enter);
  await b.until("picker", () => b.run(`return document.querySelector("#picker").checkVisibility()`));
  if (preset) await b.click(`#presets label:nth-child(${preset}) input`);
  else {
    await b.click("#custom");
    await b.type("#custom", "1");
  }
  await b.click("#enter");
};

try {
  console.log(`Firefox ${b.version}`);
  const normal = await b.tab();
  await b.go(`https://example.com/?normalmarker`);
  await b.until("example.com", async () => (await b.url()).includes("normalmarker"));
  await b.install(`${ROOT}extension`);
  await check("without the permission, private windows are off", async () => assert((await policy(b)).allowed === false, "already allowed"));

  await b.chrome(`OpenBrowserWindow({ private: true })`);
  const first = await b.until("private window", async () => (await b.tabs()).find((h) => h !== normal));
  await b.use(first);
  assert(await isPrivate(), "not a private window");
  await sleep(1000);
  await b.go(`${YT}?${SECRET}`);
  await at(YT);

  await b.use(normal);
  const { base } = await allowPrivate(b);
  await b.use(first);
  await check("a private tab that was already open goes to the gate", atGate);
  await check("both sites are gated in a private window", async () => {
    for (const url of [`${IG}?${SECRET}`, `${YT}shorts/x?${SECRET}`]) {
      await b.go("about:blank");
      await b.until("blank page", async () => (await b.url()) === "about:blank");
      await b.go(url);
      await atGate();
      assert(new URL(await b.url()).searchParams.get("url") === url, await b.url());
    }
  });

  await check("the theme and color chosen in a normal window apply to private pages, open or opened later", async () => {
    const theme = () => b.run(`return [document.documentElement.dataset.theme, document.documentElement.dataset.color, getComputedStyle(document.body).backgroundColor, document.documentElement.style.opacity].join("|")`);
    const expected = { dark: `dark|bronze|${rgb(PALETTES.bronze.bg[1])}|`, light: `light|blue|${rgb(PALETTES.blue.bg[0])}|` };
    for (const [name, system, color] of [["light", 0, "blue"], ["dark", 1, "bronze"]]) {
      await b.chrome(`Services.prefs.setIntPref("layout.css.prefers-color-scheme.content-override", arguments[0])`, system);
      await b.use(normal);
      await b.go(`${base}options/options.html`);
      await b.until("settings", () => b.run(`return document.querySelector("#themes :checked") !== null`));
      await b.click(`#themes [value="${name}"]`);
      await b.click(`#colors [value="${color}"]`);
      await b.use(first);
      await b.until("toolbar icon", async () => (await toolbar(b)).icon === COLORS[color].icon);
      await b.until(`open page in ${name}`, async () => (await theme()) === expected[name]);
      const gate = await b.url();
      await b.go("about:blank");
      await b.until("blank page", async () => (await b.url()) === "about:blank");
      await b.go(gate);
      await atGate();
      await b.until(`new page in ${name}`, async () => (await theme()) === expected[name]);
    }
  });

  let started;
  await check("a wrong quote is refused, the right one opens the site", async () => {
    await b.until("quote", () => b.run(`return document.querySelector("#typing")?.checkVisibility()`));
    await b.type("#typed", `wrong words${KEYS.enter}`);
    await sleep(400);
    assert(!(await b.run(`return document.querySelector("#picker").checkVisibility()`)), "picker opened");
    await b.clear("#typed");
    started = Date.now();
    await enter(null);
    await at(YT);
  });
  await check("the badge counts up in the private window", async () => {
    const one = await b.until("badge", badge);
    await sleep(2500);
    const two = await badge();
    assert(parseInt(two) > parseInt(one), `${one} -> ${two}`);
    return `${one} -> ${two}`;
  });

  const ig1 = await open(`${IG}?${SECRET}`);
  await atGate();
  await enter(2);
  await at(IG);
  const ig2 = await open(`${IG}explore/?${SECRET}`);
  await at(IG);

  await check("the real toolbar popup shows the pass, and its “I’m done” returns every private tab", async () => {
    await b.use(ig2);
    // Runs code inside the open popup, from the browser window that shows it.
    const inPopup = (code) =>
      b.chrome(`
        const frame = document.querySelector("#customizationui-widget-panel browser");
        if (!frame) return null;
        return new Promise((resolve) => {
          const mm = frame.messageManager;
          mm.addMessageListener("wg", function done({ data }) { mm.removeMessageListener("wg", done); resolve(data); });
          mm.loadFrameScript("data:,sendAsyncMessage('wg', " + encodeURIComponent(arguments[0]) + ")", false);
        });`, code);
    await b.chrome(`document.querySelector("#wisdom-gate_wisdom-gate_local-BAP").click()`);
    const text = await b.until("popup", () => inPopup(`content.document.querySelector("section")?.innerText`));
    assert(/^Instagram/.test(text) && /passed/.test(text) && /of 10 minutes/.test(text), text);
    await inPopup(`content.document.querySelector("section button").click()`);
    for (const tab of [ig1, ig2]) {
      await b.use(tab);
      await atGate();
    }
    await b.use(first);
    assert(!isGate(await b.url()), "the YouTube pass was ended too");
    return text.replace(/\s+/g, " ");
  });

  await check("no address is in the extension's storage while a private pass runs", async () => {
    await b.use(normal);
    await b.go(`${base}options/options.html`);
    await b.until("options", () => b.run(`return document.querySelectorAll("#sites li").length === 2`));
    const all = await b.runAsync(`return JSON.stringify(await browser.storage.local.get(null))`);
    assert(all.includes('"youtube"') && !/https?:|moz-extension:/.test(all) && !all.includes(SECRET), all.slice(0, 2000));
    return Object.keys(JSON.parse(all).state).join(", ");
  });

  await check("when time is up, private tabs return to the gate", async () => {
    await b.use(first);
    assert(Date.now() - started < 55000 && !isGate(await b.url()), "too late to observe");
    await b.until("expiry", async () => isGate(await b.url()), 70000);
    return `${((Date.now() - started) / 1000).toFixed(1)}s after the quote was started`;
  });
  await b.quit();

  await check("no private address is anywhere in the profile on disk", async () => {
    assert(filesWith("normalmarker").length > 0, "control failed: the normal address was not found either");
    assert(filesWith(SECRET).length === 0, filesWith(SECRET).join("\n"));
  });

  // ---- does the permission survive a restart?
  b = await launch();
  await check("after a restart the temporary add-on is gone", async () => assert(!(await policy(b)), "still installed"));
  await b.install(`${ROOT}extension`);
  const after = await policy(b);
  console.log(`info  “Run in Private Windows” after a restart and loading again: ${after.allowed ? "still allowed" : "off, must be set again"}`);
} catch (error) {
  await check("test run", () => Promise.reject(error));
} finally {
  await b.quit();
}
finish();
