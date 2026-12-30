// Light and dark in every color, on every page, with Firefox set to the opposite theme. About a minute.
// With --screenshots it also writes pictures to look at into e2e-tmp/.
import { writeFileSync } from "node:fs";
import { assert, checklist, freshWorkDir, KEYS, rgb, ROOT, startBrowser, toolbar, WORK } from "./driver.mjs";
import { COLORS } from "../../extension/lib/colors.js";
import { PALETTES } from "../palettes.js";

const ID = "wisdom-gate@wisdom-gate.local";
const shots = process.argv.includes("--screenshots");
const { check, finish } = checklist();
freshWorkDir();
const b = await startBrowser({});

const NAMES = Object.keys(COLORS);
const shade = (key, color) => ({ light: rgb(PALETTES[color][key][0]), dark: rgb(PALETTES[color][key][1]) });
const BG = shade("bg", "forest");
const SURFACE = shade("surface", "forest");
const other = { light: "dark", dark: "light" };
const system = (theme) => b.chrome(`Services.prefs.setIntPref("layout.css.prefers-color-scheme.content-override", arguments[0])`, theme === "dark" ? 0 : 1);
const look = () => b.run(`
  const probe = document.createElement("i");
  probe.style.backgroundColor = "Canvas";
  document.body.append(probe);
  const native = getComputedStyle(probe).backgroundColor;
  probe.remove();
  return {
    background: getComputedStyle(document.body).backgroundColor,
    schemes: [...new Set([document.documentElement, ...document.querySelectorAll("input, textarea, button")].map((e) => getComputedStyle(e).colorScheme))].join(),
    native, system: matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light",
    hidden: document.documentElement.style.opacity,
  };`);
/** The current page shows the chosen theme, while Firefox itself is set to the opposite. */
const shows = (theme, page, color = "forest") =>
  b.until(`${page} in ${theme} ${color}`, async () => {
    const l = await look();
    const ok = l.background === shade(page === "popup" ? "surface" : "bg", color)[theme] && l.schemes === theme && l.system === other[theme] &&
      (l.native === "rgb(255, 255, 255)") === (theme === "light") && l.hidden === "";
    if (!ok) throw new Error(JSON.stringify(l));
    return true;
  }, 5000);
const chosen = () => b.run(`return [document.querySelector("#themes :checked")?.value, document.querySelector("#theme-note").checkVisibility()].join()`);
const chosenColor = () => b.run(`return document.querySelector("#colors :checked")?.value`);
const pick = (theme) => b.click(`#themes [value="${theme}"]`);
/** Contrast as drawn: every visible text, edge, switch and swatch, and the focus outline of every control. */
const faint = () => b.run(`
  const rgb = (c) => c.match(/[\\d.]+/g).map(Number);
  const clear = (c) => rgb(c)[3] === 0;
  const lum = (c) => rgb(c).slice(0, 3).map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (x, y) => { const [hi, lo] = [lum(x), lum(y)].sort((p, q) => q - p); return (hi + 0.05) / (lo + 0.05); };
  const behind = (e) => { while (e && clear(getComputedStyle(e).backgroundColor)) e = e.parentElement; return getComputedStyle(e ?? document.body).backgroundColor; };
  const out = [];
  let count = 0;
  const need = (what, e, x, y, least) => { count++; const r = ratio(x, y); if (r < least) out.push(what + " " + (e.id || e.className || e.localName) + " " + r.toFixed(2)); };
  for (const e of document.body.querySelectorAll("*")) {
    if (!e.checkVisibility()) continue;
    const s = getComputedStyle(e);
    if (s.opacity !== "1") out.push("see-through " + e.id);
    if ([...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim()) || e.matches("textarea")) need("text", e, s.color, behind(e), 4.5);
    if (e.matches("textarea, input[type=text], input[type=number]")) need("edge", e, s.borderTopColor, behind(e.parentElement), 3);
    if (e.matches("button:not(.quiet, :disabled), .choices label, #presets label, .custom")) need("edge", e, s.borderTopColor, behind(e.parentElement), 3);
    if (e.matches(".swatch")) need("swatch", e, s.backgroundColor, behind(e.parentElement), 3);
    if (e.placeholder) {
      const p = getComputedStyle(e, "::placeholder");
      if (p.opacity !== "1") out.push("see-through placeholder");
      need("placeholder", e, p.color, behind(e), 4.5);
    }
    if (e.matches(".switch")) {
      need("switch edge", e, s.borderTopColor, behind(e.parentElement), 3);
      need("switch knob", e, getComputedStyle(e, "::before").backgroundColor, s.backgroundColor, 3);
    }
    if (e.matches("button, input, textarea, a, summary") && !e.disabled) {
      e.focus({ focusVisible: true });
      const f = getComputedStyle(e);
      if (f.outlineStyle !== "solid" || f.outlineWidth !== "2px") out.push("no outline " + (e.id || e.className));
      need("outline", e, f.outlineColor, behind(e.parentElement), 3);
    }
  }
  document.activeElement.blur();
  return { out, count };`);
const setTheme = (theme) => b.runAsync(`await browser.storage.local.set({ theme: arguments_[0] })`, theme);
const setColor = (color) => b.runAsync(`await browser.storage.local.set({ color: arguments_[0] })`, color);
/** Goes over the current page in both themes and all colors, Firefox set to the opposite theme each time. */
const both = async (page, name, focus) => {
  let least = Infinity;
  for (const color of NAMES) {
    await setColor(color);
    for (const theme of ["light", "dark"]) {
      await system(other[theme]);
      await setTheme(theme);
      await shows(theme, page, color);
      const { out, count } = await faint();
      assert(!out.length, `${theme} ${color}: ${out.join("; ")}`);
      least = Math.min(least, count);
      if (shots) {
        await b.run(`document.querySelector(arguments[0]).focus({ focusVisible: true })`, focus);
        const file = `${WORK}/${name}-${color}-${theme}.png`;
        if (page === "popup") await b.shootElement("body", file);
        else await b.screenshot(file, page === "settings");
      }
    }
  }
  await setColor("forest");
  return `${least} colour pairs in each of 8 palettes`;
};

try {
  console.log(`Firefox ${b.version}`);
  await b.size(1000, 800);
  await system("dark");
  await b.install(`${ROOT}extension`);
  const base = await b.until("extension address", () => b.chrome(`return WebExtensionPolicy.getByID("${ID}")?.getURL("")`));
  const gate = (url) => `${base}gate/gate.html?url=${encodeURIComponent(url)}`;
  const PAGES = { gate: gate("https://www.instagram.com/"), popup: `${base}popup/popup.html`, settings: `${base}options/options.html` };
  const settings = await b.tab();
  await b.go(PAGES.settings);
  await b.until("settings", () => b.run(`return document.querySelectorAll("#works li").length === 6`));

  await check("without a choice the pages and the selected option follow Firefox", async () => {
    await b.until("dark", async () => (await chosen()) === "dark,true" && (await look()).background === BG.dark);
    await system("light");
    await b.until("light", async () => (await chosen()) === "light,true" && (await look()).background === BG.light);
    assert((await b.run(`return document.querySelectorAll("#themes input").length`)) === 2, "not two options");
    assert(!(await b.runAsync(`return "theme" in (await browser.storage.local.get(null))`)), "a theme was stored without a choice");
  });

  await check("choosing the option that already matches fixes it", async () => {
    await pick("light");
    await b.until("note gone", async () => (await chosen()) === "light,false");
    await system("dark");
    await shows("light", "settings");
    assert((await chosen()) === "light,false", await chosen());
  });

  const tabs = { settings };
  let settingsAfter;
  for (const page of ["gate", "popup"]) {
    tabs[page] = await b.newTab();
    await b.use(tabs[page]);
    await b.go(PAGES[page]);
  }
  await check("pages opened later use the choice, and open ones change at once", async () => {
    for (const theme of ["light", "dark"]) {
      await b.use(settings);
      await system(other[theme]);
      if (theme === "dark") await pick(theme);
      for (const page of ["gate", "popup", "settings"]) {
        await b.use(tabs[page]);
        await shows(theme, page);
      }
    }
  });

  await check("without a choice the color is forest green, and so is an unknown one", async () => {
    await b.use(settings);
    assert(!(await b.runAsync(`return "color" in (await browser.storage.local.get(null))`)), "a color was stored without a choice");
    assert((await chosenColor()) === "forest" && (await toolbar(b)).icon === COLORS.forest.icon, JSON.stringify(await toolbar(b)));
    await setColor("blue");
    await shows("dark", "settings", "blue");
    await setColor("purple");
    await shows("dark", "settings");
    await b.until("forest", async () => (await chosenColor()) === "forest" && (await toolbar(b)).icon === COLORS.forest.icon);
  });

  await check("a color changes every open page and the toolbar icon at once, by mouse and by keyboard", async () => {
    await b.use(settings);
    await b.click(`#colors [value="green"]`);
    for (const color of ["green", "bronze", "blue"]) {
      await b.use(settings);
      if (color !== "green") await b.type("#colors :checked", "\uE012"); // arrow left
      await b.until(color, async () => (await chosenColor()) === color);
      for (const page of ["gate", "popup", "settings"]) {
        await b.use(tabs[page]);
        await shows("dark", page, color);
      }
      await b.until("icon", async () => (await toolbar(b)).icon === COLORS[color].icon);
    }
    assert((await chosen()) === "dark,false", "the theme changed too");
    const names = await b.run(`return [...document.querySelectorAll("#colors label")].map((l) => l.innerText.trim() + (l.querySelector(".swatch").checkVisibility() && l.querySelector("input").checkVisibility() ? "" : "?")).join()`);
    assert(names === "Forest green,Moonlit blue,Parchment and bronze,Fresh green", names);
  });

  await check("the settings fit a narrow window", async () => {
    for (const width of [450, 320]) {
      await b.size(width, 800);
      const [scroll, client] = await b.run("return [document.documentElement.scrollWidth, document.documentElement.clientWidth]");
      assert(scroll <= client, `${width}: ${scroll} > ${client}`);
      if (shots) {
        await b.run(`document.querySelector("#colors").scrollIntoView({ block: "center" })`);
        await b.screenshot(`${WORK}/colors-${width}.png`);
      }
    }
    await b.size(1000, 800);
  });

  await check("the opened toolbar popup has the chosen theme and color", async () => {
    await b.chrome(`document.querySelector("#wisdom-gate_wisdom-gate_local-BAP").click()`);
    const colour = await b.until("popup", () => b.chrome(`
      const frame = document.querySelector("#customizationui-widget-panel browser");
      if (!frame) return null;
      return new Promise((resolve) => {
        const mm = frame.messageManager;
        mm.addMessageListener("wg", function done({ data }) { mm.removeMessageListener("wg", done); resolve(data); });
        mm.loadFrameScript("data:,sendAsyncMessage('wg', " + encodeURIComponent("content.document.querySelector('footer') && content.getComputedStyle(content.document.body).backgroundColor") + ")", false);
      });`));
    await b.chrome(`document.querySelector("#customizationui-widget-panel").hidePopup()`);
    assert(colour === shade("surface", "blue").dark, colour);
  });

  // Notes the page's colours at each paint while it loads.
  const paints = async (url) => {
    await b.go("about:blank");
    await b.until("blank page", async () => (await b.url()) === "about:blank");
    await b.chrome(`
      window.wgPaints = [];
      if (window.wgListening) return;
      window.wgListening = true;
      const mm = window.messageManager; // every tab, also after Firefox moves it to another process
      mm.addMessageListener("wg-paint", ({ data }) => window.wgPaints.push(data));
      mm.loadFrameScript("data:," + encodeURIComponent(\`addEventListener("MozAfterPaint", () => {
        const d = content.document;
        if (d.documentURI.startsWith("moz-extension:") && d.body) sendAsyncMessage("wg-paint", (content.getComputedStyle(d.documentElement).opacity === "0" ? "held " : "") + content.getComputedStyle(d.body).backgroundColor);
      }, true);\`), true);`);
    await b.go(url);
    await b.until("paints", () => b.chrome(`return window.wgPaints.some((p) => !p.startsWith("held"))`));
    return b.chrome(`return window.wgPaints`);
  };
  await check("no paint of a loading page has the wrong theme or color", async () => {
    await b.use(settings);
    await system("light");
    await setTheme("dark");
    await shows("dark", "settings", "blue");
    const right = { bg: shade("bg", "blue").dark, surface: shade("surface", "blue").dark };
    const seen = [];
    for (const [page, url] of Object.entries(PAGES)) {
      const list = await paints(url);
      const wrong = list.filter((p) => !p.startsWith("held") && p !== (page === "popup" ? right.surface : right.bg));
      assert(!wrong.length, `${page}: ${list.join(" | ")}`);
      seen.push(`${page} ${list.length}`);
    }
    for (const copy of ["theme", "color"]) { // only "color" is missing in the first page after the update that brought colors
      await b.run(`localStorage.removeItem(arguments[0])`, copy);
      const list = await paints(PAGES.settings);
      assert(!list.some((p) => !p.startsWith("held") && p !== right.bg), `without the copy of ${copy}: ${list.join(" | ")}`);
      seen.push(`without the copy of ${copy} ${list.length}`);
    }
    return `paints: ${seen.join(", ")}`;
  });

  await check("gate with a mistake: readable in all palettes", async () => {
    await b.use(tabs.gate);
    await b.until("quote", () => b.run(`return document.querySelector("#typing").checkVisibility()`));
    await b.type("#typed", "wrongword");
    await b.until("mistake", () => b.run(`return document.querySelector(".wrong") !== null`));
    return both("gate", "gate-mistake", "#typed");
  });
  await check("gate with every word typed: readable in all palettes", async () => {
    await b.clear("#typed");
    await b.type("#typed", await b.run(`return [...document.querySelectorAll("blockquote")].map((q) => q.textContent).join(" ")`));
    await b.until("ready", () => b.run(`return document.querySelector("#continue.ready") !== null`));
    return both("gate", "gate-ready", "#continue");
  });
  await check("time picker: readable in all palettes", async () => {
    await b.clear("#typed");
    await b.type("#typed", (await b.run(`return [...document.querySelectorAll("blockquote")].map((q) => q.textContent).join(" ")`)) + KEYS.enter);
    await b.until("picker", () => b.run(`return document.querySelector("#picker").checkVisibility()`));
    return both("gate", "time-picker", "#custom");
  });
  await check("popup: readable in all palettes, with a pass and without", async () => {
    await b.use(tabs.popup);
    const empty = await both("popup", "popup-empty", "#settings");
    const url = "https://www.instagram.com/";
    const reply = await b.runAsync(`return browser.runtime.sendMessage({ type: "gate:start", url: arguments_[0], minutes: 10 })`, url);
    assert(reply.value?.ok !== false, JSON.stringify(reply));
    await b.go(PAGES.popup);
    await b.until("pass", () => b.run(`return document.querySelector("section") !== null`));
    return `${empty}; ${await both("popup", "popup", "section button")}`;
  });
  await check("settings: readable in all palettes, with disabled controls, switches, open forms and the import help", async () => {
    await b.use(settings);
    await b.go(PAGES.settings);
    for (const book of ["kjv", "aurelius", "imitation", "bennett", "walden"]) {
      await b.until(book, () => b.run(`return document.querySelector("#book-" + arguments[0])?.checked`, book));
      await b.click(`#book-${book}`);
      await b.until(`${book} off`, () => b.run(`return !document.querySelector("#book-" + arguments[0]).checked`, book));
    }
    await b.until("disabled", () => b.run(`return document.querySelector("#book-pascal").disabled && document.querySelector("#remove-pascal").disabled`));
    writeFileSync(`${WORK}/bad.json`, "[1,");
    await b.type("#file", `${WORK}/bad.json`);
    await b.until("import error", () => b.run(`return document.querySelector("#report .error") !== null && document.querySelector("#import-help").open`));
    await b.click("#add-quote");
    await b.click("#add-site");
    return both("settings", "settings", "#book-kjv");
  });

  await check("the time badge has the chosen color, and turns red for the last minute", async () => {
    // Gives the running pass of ten minutes a new end by loading the add-on again with changed data.
    const seen = [];
    const reload = async () => {
      await b.use(await b.newTab());
      await b.go("about:blank");
      await b.install(`${ROOT}extension`);
      await b.until("loaded", () => b.chrome(`return WebExtensionPolicy.getByID("${ID}")?.active`));
    };
    await b.use(settings);
    await b.use(await b.newTab());
    await b.go("https://www.instagram.com/");
    const site = await b.tab();
    await b.until("Instagram", async () => (await b.url()).startsWith("https://www.instagram.com/"), 20000);
    const badge = (color, key) => b.until(`${key} of ${color}`, async () => {
      const t = await toolbar(b);
      if (!t.text || t.background !== rgb(COLORS[color][key])) throw new Error(JSON.stringify(t));
      return true;
    });
    const inSettings = async (work) => { await b.use(settings); await work(); await b.use(site); };
    for (const color of NAMES) {
      await inSettings(() => setColor(color));
      await badge(color, "badge");
      seen.push(color);
    }
    await inSettings(async () => {
      await b.runAsync(`const { state } = await browser.storage.local.get("state");
        state.passes.instagram.endsAt = Date.now() + 50000;
        await browser.storage.local.set({ state, color: "bronze" });`);
    });
    await reload();
    settingsAfter = await b.tab();
    await b.use(site);
    await badge("bronze", "ending");
    assert((await toolbar(b)).icon === COLORS.bronze.icon, "icon after loading again");
    await b.use(settingsAfter);
    await b.go(PAGES.settings);
    await b.until("settings", () => b.run(`return document.querySelector("#colors :checked") !== null`));
    await setColor("blue");
    await b.use(site);
    await badge("blue", "ending");
    await b.use(settingsAfter);
    return `${seen.join(", ")}, then red`;
  });

  await check("the choice and the other data survive loading the add-on again", async () => {
    const all = JSON.parse(await b.runAsync(`return JSON.stringify(await browser.storage.local.get(null))`));
    assert(all.theme === "dark" && all.color === "blue" && Object.keys(all).sort().join() === "color,state,theme", Object.keys(all).join());
    await b.use(await b.newTab());
    await b.go("about:blank");
    await b.install(`${ROOT}extension`);
    await b.until("loaded", () => b.chrome(`return WebExtensionPolicy.getByID("${ID}")?.active`));
    await b.go(PAGES.settings);
    await shows("dark", "settings", "blue");
    await b.until("choice", async () => (await chosen()) === "dark,false" && (await chosenColor()) === "blue" && (await toolbar(b)).icon === COLORS.blue.icon);
    const again = JSON.parse(await b.runAsync(`return JSON.stringify(await browser.storage.local.get(null))`));
    assert(JSON.stringify(again.state.sites) === JSON.stringify(all.state.sites), "sites changed");
    assert((await b.run(`return document.querySelector("#book-kjv").checked`)) === false, "book setting lost");
  });
} catch (error) {
  await check("test run", () => Promise.reject(error));
} finally {
  await b.quit();
}
finish();
