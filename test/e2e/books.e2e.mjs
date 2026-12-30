// Switching off, removing and restoring books of the starter pack. About 35 seconds.
// With --screenshots it also saves views of the settings to e2e-tmp for a look.
import { assert, checklist, freshWorkDir, KEYS, ROOT, startBrowser, WORK } from "./driver.mjs";

const ID = "wisdom-gate@wisdom-gate.local";
const YT = "https://www.youtube.com/";
const IG = "https://www.instagram.com/";
const { check, finish } = checklist();
freshWorkDir();
const b = await startBrowser({});

const note = () => b.run(`const n = document.querySelector("#books-note"); return n.hidden ? "" : n.textContent`);
const noted = (pattern) => b.until(String(pattern), async () => pattern.test(await note()));
/** key -> [on, disabled]; "all" is the switch for all books. */
const switches = () =>
  b.run(`return Object.fromEntries([...document.querySelectorAll(".switch")].map(s => [s.id.replace("book-", "").replace("all-books", "all"), [s.indeterminate ? "mixed" : s.checked, s.disabled]]))`);
const stateOf = (key, on) => b.until(`${key} is ${on}`, async () => (await switches())[key][0] === on);
const sources = () =>
  b.until("a quote", () => b.run(`return document.querySelector("#typing")?.checkVisibility() && [...document.querySelectorAll("figcaption")].map(f => f.textContent).join(" | ")`));
const quote = () => b.run(`return [...document.querySelectorAll("blockquote")].map(q => q.textContent).join(" ")`);
/** Opens a gate from a blank page, so nothing is read from the page before. */
const visit = async (url) => {
  await b.go("about:blank");
  await b.until("blank page", async () => (await b.url()) === "about:blank");
  await b.go(url);
  await b.until(`gate for ${url}`, async () => (await b.url()).endsWith(`gate.html?url=${encodeURIComponent(url)}`));
};
const addQuote = async (text) => {
  await b.click("#add-quote");
  await b.type(`#quote-form [name="text"]`, text);
  await b.type(`#quote-form [name="source"]`, "Mine");
  await b.click("#quote-form .primary");
  await b.until("saved", () => b.run(`return document.querySelector("#quotes").innerText.includes(arguments[0])`, text));
};

try {
  await b.size(1000, 900);
  const gate = await b.tab();
  await b.install(`${ROOT}extension`);
  const base = await b.until("extension address", () => b.chrome(`return WebExtensionPolicy.getByID("${ID}")?.getURL("")`));
  const settings = await b.newTab();
  await b.use(settings);
  await b.go(`${base}options/options.html`);
  await b.until("switches", async () => Object.keys(await switches()).length === 7);

  await check("all books start on, and all cannot be turned off without an own quote", async () => {
    const all = await switches();
    assert(Object.values(all).every(([on]) => on === true) && all.all[1] && !all.kjv[1], JSON.stringify(all));
    assert(/add a quote of your own first/.test(await note()), await note());
  });

  await check("the last book cannot be turned off, and the page says why", async () => {
    for (const key of ["kjv", "aurelius", "imitation", "bennett", "walden"]) {
      await b.click(`#book-${key}`);
      await stateOf(key, false);
      assert((await b.run("return document.activeElement.id")) === `book-${key}`, "focus lost");
    }
    const now = await switches();
    assert(now.pascal[0] === true && now.pascal[1] === true && now.all[0] === "mixed", JSON.stringify(now));
    assert(await b.run(`return document.querySelector("#why-pascal").checkVisibility() && document.querySelector("#remove-pascal").disabled && !document.querySelector("#remove-kjv").disabled`), "no explanation in the row");
    const reply = await b.runAsync(`return browser.runtime.sendMessage({ type: "books:set", key: "pascal", on: false })`);
    assert(!reply.ok && /Add a quote of your own/.test(reply.error), JSON.stringify(reply));
  });

  await check("the gate only shows the book that is on", async () => {
    await b.use(gate);
    await visit(YT);
    for (let i = 0; i < 5; i++) {
      assert(/^(Blaise Pascal, Pensées[^|]*( \| )?)+$/.test(await sources()), await sources());
      const before = await quote();
      await b.click("#swap");
      await b.until("another quote", async () => (await quote()) !== before);
    }
  });

  await check("a gate already open keeps its quote; “Different quote” follows the setting", async () => {
    const before = await quote();
    await b.use(settings);
    await b.click("#book-walden");
    await stateOf("walden", true);
    await b.click("#book-pascal");
    await stateOf("pascal", false);
    await b.use(gate);
    assert((await quote()) === before, "the open gate changed");
    await b.click("#swap");
    await b.until("Thoreau", async () => /^Henry David Thoreau/.test(await sources()));
  });

  await check("a quote waiting for a closed gate is replaced when its book is turned off", async () => {
    await b.go("about:blank");
    await b.until("blank page", async () => (await b.url()) === "about:blank");
    await b.use(settings);
    await b.click("#book-aurelius");
    await stateOf("aurelius", true);
    await b.click("#book-walden");
    await stateOf("walden", false);
    await b.use(gate);
    await visit(YT);
    assert(/^Marcus Aurelius/.test(await sources()), await sources());
  });

  await check("with an own quote every book can be turned off, and the gate uses that quote", async () => {
    await b.use(settings);
    await addQuote("Go outside first.");
    await b.click("#all-books"); // mixed -> all on
    await stateOf("all", true);
    await b.click("#all-books");
    await stateOf("all", false);
    await noted(/only your own quotes/);
    await b.use(gate);
    await visit(IG);
    assert((await sources()) === "Mine" && (await quote()) === "Go outside first.", await quote());
    await b.type("#typed", "go outside");
    await b.click("#swap");
    await b.until("explanation", () => b.run(`return document.querySelector("#notice").textContent === "There is no other quote of this length."`));
    assert((await b.run(`return document.querySelector("#typed").value`)) === "go outside", "typed text was lost");
    await b.type("#typed", ` first${KEYS.enter}`);
    await b.until("picker", () => b.run(`return document.querySelector("#picker").checkVisibility()`));
  });

  await check("deleting the last own quote falls back to the whole pack, and settings says so", async () => {
    await b.use(settings);
    await b.run(`window.confirm = () => true; [...document.querySelectorAll("#quotes button")].at(-1).click()`);
    await noted(/uses the whole starter pack/);
    await b.use(gate);
    await visit(`${YT}feed/x`);
    await sources();
    await b.click("#swap");
    await b.until("a pack passage", async () => /Translated by|King James|Original English/.test(await sources()));
  });

  await check("the choice survives reloading the add-on", async () => {
    await b.use(settings);
    await b.click("#book-kjv");
    await stateOf("kjv", true);
    await b.use(gate);
    await b.go("https://example.com/");
    await b.until("example.com", async () => (await b.url()).startsWith("https://example.com"));
    await b.install(`${ROOT}extension`);
    await b.go(`${base}options/options.html`);
    await b.until("switches", async () => Object.keys(await switches()).length === 7);
    const now = await switches();
    assert(now.kjv[0] === true && now.pascal[0] === false && now.all[0] === "mixed", JSON.stringify(now));
  });

  // ---- removing. Now: the Bible on, all others off, no own quote.
  const look = (name, full = true) => process.argv.includes("--screenshots") && b.screenshot(`${WORK}/${name}.png`, full);
  const listed = () => b.run(`return [...document.querySelectorAll("#works li")].filter(li => li.checkVisibility()).map(li => li.querySelector(".switch").value).join()`);
  const listIs = (keys) => b.until(`list ${keys}`, async () => (await listed()) === keys);
  const focused = (id) => b.until(`focus on ${id}`, async () => (await b.run("return document.activeElement.id")) === id);
  const visible = (id) => b.run(`return document.getElementById(arguments[0]).checkVisibility()`, id);

  await check("without an own quote the last usable book and all books cannot be removed", async () => {
    assert(!(await visible("restore-books")), "restore shown although nothing is removed");
    assert(await b.run(`return document.querySelector("#remove-kjv").disabled && document.querySelector("#remove-books").disabled`), "enabled");
    assert((await visible("why-kjv")) && /add a quote of your own first/.test(await note()), await note());
    for (const key of ["kjv", null]) {
      const reply = await b.runAsync(`return browser.runtime.sendMessage({ type: "books:remove", key: arguments_[0] })`, key);
      assert(!reply.ok && /Add a quote of your own/.test(reply.error), JSON.stringify(reply));
    }
  });

  await check("a removed book leaves the list and the focus moves to the next one", async () => {
    await b.click("#remove-aurelius");
    await listIs("kjv,imitation,bennett,walden,pascal");
    await focused("remove-imitation");
    assert(await visible("restore-books"), "no way to restore");
    await b.type("#remove-pascal", KEYS.enter); // from the keyboard; the last row, so the focus goes up
    await listIs("kjv,imitation,bennett,walden");
    await focused("remove-walden");
    await look("books-last");
  });

  await check("removal and switches survive reloading the add-on", async () => {
    await b.go("https://example.com/");
    await b.until("example.com", async () => (await b.url()).startsWith("https://example.com"));
    await b.install(`${ROOT}extension`);
    await b.go(`${base}options/options.html`);
    await listIs("kjv,imitation,bennett,walden");
    const now = await switches();
    assert(now.kjv[0] === true && now.walden[0] === false, JSON.stringify(now));
  });

  await check("restoring brings removed books back switched on and leaves the rest", async () => {
    await b.click("#restore-books");
    await listIs("kjv,aurelius,imitation,bennett,walden,pascal");
    await focused("all-books");
    const now = await switches();
    assert(now.aurelius[0] && now.pascal[0] && !now.walden[0], JSON.stringify(now));
    assert(!(await visible("restore-books")), "restore still shown");
  });

  await check("with an own quote all can be removed; the section shrinks and the gate uses that quote", async () => {
    await addQuote("Go outside first.");
    await b.until("enabled", () => b.run(`return !document.querySelector("#remove-books").disabled`));
    await b.click("#remove-books");
    await listIs("");
    await focused("restore-books");
    const text = (await b.run(`return document.querySelector("#restore-books").closest("section").innerText`)).split(/\n+/);
    assert(text.length === 3 && /only your own quotes/.test(text[1]), JSON.stringify(text));
    await look("books-removed");
    await visit(YT);
    assert((await sources()) === "Mine" && (await quote()) === "Go outside first.", await quote());
    await b.go(`${base}options/options.html`);
    await b.until("own quote listed", () => b.run(`return document.querySelectorAll("#quotes button").length === 2`));
    await listIs("");
  });

  await check("deleting the last own quote then uses the pack without listing removed books", async () => {
    await b.run(`window.confirm = () => true; [...document.querySelectorAll("#quotes button")].at(-1).click()`);
    await b.until("explanation", () => b.run(`return /for now the gate uses the whole starter pack/.test(document.querySelector("#no-books").innerText)`));
    assert((await listed()) === "", await listed());
    await visit(YT);
    await sources();
    await b.click("#swap");
    await b.until("a pack passage", async () => /Translated by|King James|Original English/.test(await sources()));
    assert(/Translated by|King James|Original English/.test(await sources()), await sources());
  });

  await check("narrow and dark settings do not overflow", async () => {
    await b.go(`${base}options/options.html`);
    await b.until("restore control", () => visible("restore-books"));
    await b.click("#restore-books");
    await listIs("kjv,aurelius,imitation,bennett,walden,pascal");
    await b.click("#remove-kjv");
    await b.click("#book-pascal");
    await b.chrome(`Services.prefs.setIntPref("layout.css.prefers-color-scheme.content-override", 0)`);
    await b.size(450, 900);
    await b.until("mixed", async () => (await switches()).all[0] === "mixed");
    const [scroll, client] = await b.run("return [document.documentElement.scrollWidth, document.documentElement.clientWidth]");
    assert(scroll <= client, `${scroll} > ${client}`);
    await look("books-narrow-dark");
  });
} catch (error) {
  await check("test run", () => Promise.reject(error));
} finally {
  await b.quit();
}
finish();
