// The on/off switches of the starter pack. About 25 seconds.
import { assert, checklist, freshWorkDir, KEYS, ROOT, startBrowser } from "./driver.mjs";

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
  await b.until("switches", async () => Object.keys(await switches()).length === 8);

  await check("all books start on, and all cannot be turned off without an own quote", async () => {
    const all = await switches();
    assert(Object.values(all).every(([on]) => on === true) && all.all[1] && !all.kjv[1], JSON.stringify(all));
    assert(/until you add a quote of your own/.test(await note()), await note());
  });

  await check("the last book cannot be turned off, and the page says why", async () => {
    for (const key of ["kjv", "aurelius", "epictetus", "dhammapada", "analects", "imitation"]) {
      await b.click(`#book-${key}`);
      await stateOf(key, false);
      assert((await b.run("return document.activeElement.id")) === `book-${key}`, "focus lost");
    }
    const now = await switches();
    assert(now.tao[0] === true && now.tao[1] === true && now.all[0] === "mixed", JSON.stringify(now));
    assert(/last book/.test(await note()), await note());
    const reply = await b.runAsync(`return browser.runtime.sendMessage({ type: "books:set", key: "tao", on: false })`);
    assert(!reply.ok && /Add a quote of your own/.test(reply.error), JSON.stringify(reply));
  });

  await check("the gate only shows the book that is on", async () => {
    await b.use(gate);
    await b.go(YT);
    for (let i = 0; i < 5; i++) {
      assert(/^(Lao-Tse, Tao Te Ching[^|]*( \| )?)+$/.test(await sources()), await sources());
      const before = await quote();
      await b.click("#swap");
      await b.until("another quote", async () => (await quote()) !== before);
    }
  });

  await check("a gate already open keeps its quote; “Different quote” follows the setting", async () => {
    const before = await quote();
    await b.use(settings);
    await b.click("#book-epictetus");
    await stateOf("epictetus", true);
    await b.click("#book-tao");
    await stateOf("tao", false);
    await b.use(gate);
    assert((await quote()) === before, "the open gate changed");
    await b.click("#swap");
    await b.until("Epictetus", async () => /^Epictetus/.test(await sources()));
  });

  await check("a quote waiting for a closed gate is replaced when its book is turned off", async () => {
    await b.go("about:blank");
    await b.use(settings);
    await b.click("#book-aurelius");
    await stateOf("aurelius", true);
    await b.click("#book-epictetus");
    await stateOf("epictetus", false);
    await b.use(gate);
    await b.go(YT);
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
    await b.go(IG);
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
    await b.go("about:blank");
    await b.go(`${YT}feed/x`);
    await sources();
    await b.click("#swap");
    await b.until("a pack passage", async () => /Translated by|King James/.test(await sources()));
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
    await b.until("switches", async () => Object.keys(await switches()).length === 8);
    const now = await switches();
    assert(now.kjv[0] === true && now.tao[0] === false && now.all[0] === "mixed", JSON.stringify(now));
  });
} catch (error) {
  await check("test run", () => Promise.reject(error));
} finally {
  await b.quit();
}
finish();
