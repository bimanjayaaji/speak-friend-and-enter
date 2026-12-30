// Restart behaviour with a permanently installed copy. Release Firefox refuses
// unsigned add-ons, so this needs Firefox Developer Edition:
//   GATE_FIREFOX=/path/to/firefox node test/e2e/restart.e2e.mjs
// Takes about a minute.
import { spawnSync } from "node:child_process";
import { assert, checklist, freshWorkDir, KEYS, rgb, ROOT, sleep, startBrowser, toolbar, WORK } from "./driver.mjs";
import { COLORS } from "../../extension/lib/colors.js";

const binary = process.env.GATE_FIREFOX;
const geckodriver = process.env.GATE_GECKODRIVER ?? "geckodriver";
if (!binary) throw new Error("Set GATE_FIREFOX to a Firefox Developer Edition binary.");
const YT = "https://www.youtube.com/";
const IG = "https://www.instagram.com/";
const { check, finish } = checklist();
freshWorkDir();
const xpi = `${WORK}/speak-friend-and-enter.xpi`;
const zip = spawnSync("zip", ["-qr", xpi, "."], { cwd: `${ROOT}extension` });
if (zip.status !== 0) throw new Error("zip failed");

const launch = () =>
  startBrowser({
    geckodriver, binary, ownHome: true, args: ["-profile", `${WORK}/profile`],
    prefs: {
      "xpinstall.signatures.required": false,
      "browser.startup.page": 3, // reopen the previous tabs
      "browser.sessionstore.resume_from_crash": true,
      "extensions.webextensions.background-delayed-startup": true,
    },
  });
const uris = (b) => b.chrome(`return gBrowser.tabs.map(t => t.linkedBrowser.currentURI.spec)`);
const stored = (b) => b.runAsync(`return (await browser.storage.local.get("state")).state`);
const isGate = (u) => u.includes("/gate/gate.html?url=");

let b = await launch();
try {
  console.log(`Firefox ${b.version}`);
  await b.install(xpi, false);
  const base = await b.until("extension address", () => b.chrome(`return WebExtensionPolicy.getByID("wisdom-gate@wisdom-gate.local")?.getURL("")`));
  const enter = async (url) => {
    await b.go(url);
    await b.until("quote", () => b.run(`return document.querySelector("#typing")?.checkVisibility()`));
    const quote = await b.run(`return [...document.querySelectorAll("blockquote")].map(q => q.textContent).join(" ")`);
    await b.type("#typed", quote + KEYS.enter);
    await b.until("picker", () => b.run(`return document.querySelector("#picker").checkVisibility()`));
    await b.click("#enter");
    await b.until(url, async () => (await b.url()).startsWith(url), 20000);
  };
  await enter(YT);
  await b.use(await b.newTab());
  await enter(IG);
  await b.use(await b.newTab());
  await b.go(IG + "explore/");
  await b.until("explore", async () => (await b.url()).startsWith(IG), 20000);
  const instagramTab = await b.tab();
  await b.use(await b.newTab());
  await b.go(`${base}options/options.html`);
  await sleep(800);
  // Instead of waiting five minutes: Instagram's pass ends while Firefox is
  // closed, and YouTube's reaches its last minute soon after the restart.
  const before = await b.runAsync(`
    const { state } = await browser.storage.local.get("state");
    const now = Date.now();
    state.passes.instagram.endsAt = now + 4000;
    state.passes.youtube.endsAt = now + 85000;
    await browser.storage.local.set({ state, color: "bronze" });
    return state;`);
  await b.closeTab();
  await b.use(instagramTab);
  await sleep(500);
  await b.quit();
  await sleep(4000);

  b = await launch();
  await b.until("restored tabs", async () => (await uris(b)).length >= 3, 20000);
  await check("a pass that ended while Firefox was closed: its restored tabs are gated", async () => {
    let now;
    await b.until("Instagram gated", async () => {
      now = await uris(b);
      return !now.some((u) => u.startsWith(IG)) && now.filter((u) => isGate(u) && u.includes("instagram")).length === 2;
    }).catch(() => assert(false, now.join("\n")));
  });
  await check("the toolbar icon and the badge have the chosen color from the start", async () => {
    const youtube = await b.until("YouTube tab", async () => {
      for (const tab of await b.tabs()) {
        await b.use(tab);
        if ((await b.url()).startsWith(YT)) return tab;
      }
      return null;
    });
    await b.use(youtube);
    let now;
    await b.until("bronze", async () => {
      now = await toolbar(b);
      return now.icon === COLORS.bronze.icon && now.text && now.background === rgb(COLORS.bronze.badge);
    }).catch(() => assert(false, JSON.stringify(now)));
  });
  await check("a pass that is still running goes on, with the same end time", async () => {
    const now = await uris(b);
    assert(now.some((u) => u.startsWith(YT)), now.join("\n"));
    await b.use(await b.newTab());
    await b.go(`${base}options/options.html`);
    await sleep(800);
    const after = await stored(b);
    assert(after.passes.youtube?.endsAt === before.passes.youtube.endsAt, JSON.stringify(after.passes));
    assert(after.passes.youtube.startedAt === before.passes.youtube.startedAt && !after.passes.instagram, JSON.stringify(after.passes));
    assert(after.day.count === 2, `count ${after.day.count}`);
  });
  await check("a notification comes one minute before the end", async () => {
    const seen = await b.until("notification", async () => {
      const all = await b.runAsync(`return browser.notifications.getAll()`);
      return all["warning-youtube"];
    }, 40000);
    const left = (before.passes.youtube.endsAt - Date.now()) / 1000;
    assert(left > 55 && left <= 60, `${left}s before the end`);
    return `“${seen.title}”, ${left.toFixed(0)}s before the end`;
  });
} catch (error) {
  await check("test run", () => Promise.reject(error));
} finally {
  await b.quit();
}
finish();
