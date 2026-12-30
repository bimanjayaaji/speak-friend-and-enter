// Options page: own quotes, import, export, sites and site access. About 20 seconds.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { EXAMPLE } from "../../extension/lib/library.js";
import { assert, checklist, freshWorkDir, KEYS, ROOT, sleep, startBrowser, WORK } from "./driver.mjs";

const shots = process.argv.includes("--screenshots") ? `${ROOT}docs/screenshots` : null;
const { check, finish } = checklist();
freshWorkDir();
// Firefox's own permission question cannot be clicked from a test; this pref answers it with "Allow".
const b = await startBrowser({ prefs: {
  "extensions.webextOptionalPermissionPrompts": false,
  "browser.download.folderList": 2, "browser.download.dir": `${WORK}/tmp`, "browser.download.useDownloadDir": true,
} });
const body = () => b.run("return document.body.innerText");
const fill = async (form, values) => {
  for (const [name, value] of Object.entries(values)) {
    await b.clear(`${form} [name="${name}"]`);
    await b.type(`${form} [name="${name}"]`, value);
  }
  await b.click(`${form} .primary`);
};
const see = (what) => b.until(what, async () => (await body()).includes(what));

try {
  await b.size(1000, 900);
  await b.install(`${ROOT}extension`);
  const base = await b.until("extension address", () =>
    b.chrome(`return WebExtensionPolicy.getByID("wisdom-gate@wisdom-gate.local")?.getURL("")`));
  const options = `${base}options/options.html`;
  await b.go(options);
  await see("youtube.com, youtu.be");

  await check("add a quote; markup stays plain text", async () => {
    await b.click("#add-quote");
    await fill("#quote-form", { text: "<img src=x onerror=alert(1)> Waste no more time arguing", source: "<b>Me</b>", tags: "time, focus" });
    await see("<img src=x onerror=alert(1)> Waste no more time arguing");
    assert(!(await b.run(`return document.querySelector("#quotes img, #quotes b")`)), "markup was interpreted");
  });

  await check("a duplicate is refused", async () => {
    await b.click("#add-quote");
    await fill("#quote-form", { text: "IMG src=x onerror=alert(1): waste no more time, arguing!" });
    await see("You already have this quote.");
    await b.click("#quote-form .cancel");
  });

  await check("edit a quote", async () => {
    await b.click("#quotes li button");
    await fill("#quote-form", { text: "What we do every day matters more than what we do once in a while.", source: "A note to myself", tags: "habit, time" });
    await see("matters more than");
    assert(!(await body()).includes("Waste no more"), "old text remains");
  });

  await check("import adds, skips duplicates and reports bad entries", async () => {
    const file = `${WORK}/import.json`;
    writeFileSync(file, JSON.stringify([
      { text: "Rest is part of the work.", source: "Notebook, page 12", tags: ["rest"] },
      { text: "rest is part of the work" }, { text: 5 },
      { text: "Close the tab and open the window.", source: "", tags: [] },
    ]));
    await b.type("#file", file);
    await see("Added 2. Skipped 1 you already had and 1 that could not be read.");
    await see("Entry 3 has no text.");
  });

  await check("export contains every quote", async () => {
    const reply = await b.runAsync(`return browser.runtime.sendMessage({ type: "quotes:export" })`);
    const data = JSON.parse(reply.value);
    assert(data.format === "wisdom-gate-quotes" && data.quotes.length === 3, reply.value);
  });

  if (shots) {
    await b.click("#book-epictetus");
    await b.until("mixed", () => b.run(`return document.querySelector("#all-books").indeterminate`));
    await b.screenshot(`${shots}/options.png`, true);
    await b.click("#all-books");
  }

  await check("delete a quote", async () => {
    await b.run(`window.confirm = () => true; [...document.querySelectorAll("#quotes li:last-child button")].at(-1).click()`);
    await b.until("two quotes", async () => (await b.run(`return document.querySelectorAll("#quotes li").length`)) === 2);
  });

  await check("a new site is gated once saved", async () => {
    await b.click("#add-site");
    await fill("#site-form", { name: "Example", domains: "https://www.example.com/path" });
    await see("example.com");
    const page = await b.tab();
    await b.use(await b.newTab());
    await b.go("https://sub.example.com/x");
    await b.until("gate", async () => (await b.url()).includes("gate.html?url=https%3A%2F%2Fsub.example.com"));
    await b.closeTab();
    await b.use(page);
  });

  await check("missing access is shown on the options page and the toolbar", async () => {
    await b.runAsync(`return browser.permissions.remove({ origins: ["*://*.example.com/*"] })`);
    await see("Not gated: Firefox has not allowed access to this site.");
    const badge = await b.until("badge", () => b.chrome(`return document.querySelector("#wisdom-gate_wisdom-gate_local-BAP").getAttribute("badge")`));
    assert(badge === "!", badge);
    await b.click("#sites .primary");
    await b.until("access", async () => !(await body()).includes("Not gated:"));
  });

  await check("removing a site stops gating it and gives the access back", async () => {
    await b.run(`window.confirm = () => true; [...document.querySelectorAll("#sites li:last-child button")].at(-1).click()`);
    await b.until("gone", async () => !(await body()).includes("example.com"));
    assert(!(await b.runAsync(`return browser.permissions.contains({ origins: ["*://*.example.com/*"] })`)), "access kept");
  });

  await check("the import help opens by keyboard; its example downloads and imports", async () => {
    const open = () => b.run(`return document.querySelector("#import-help").open`);
    assert(!(await open()), "open from the start");
    await b.type("#import-help summary", KEYS.enter);
    await b.until("open", open);
    assert((await b.run(`return document.querySelector("#example").textContent`)) === EXAMPLE.trim(), "another example is shown");
    await b.type("#download-example", KEYS.enter);
    const file = `${WORK}/tmp/example-quotes.json`;
    await b.until("download", () => existsSync(file) && readFileSync(file, "utf8") === EXAMPLE);
    await b.type("#file", file);
    await see("Added 2. Skipped 0 you already had and 0 that could not be read.");
    await b.type("#file", file);
    await see("Added 0. Skipped 2 you already had and 0 that could not be read.");
  });

  await check("a file that cannot be read is explained, and the help opens", async () => {
    const said = [];
    for (const [name, content, expected] of [
      ["comma", EXAMPLE.replace("},", "}"), /not valid JSON\. Look at line 7 and the line before it/],
      ["curly", EXAMPLE.replace('"text": "Write your first quote here."', "“text”: “Hello”"), /Look at line 3 and/],
      ["first line", "[1,", /not valid JSON\. Look at line 1: a comma/],
      ["words", "My favourite quotes", /This is not a JSON file\. Only JSON can be imported/],
      ["empty", "", /The file is empty\./],
      ["single", '{ "text": "Alone" }', /no list of quotes/],
    ]) {
      await b.run(`document.querySelector("#import-help").open = false; document.querySelector("#report").replaceChildren()`);
      writeFileSync(`${WORK}/${name}.json`, content);
      await b.type("#file", `${WORK}/${name}.json`);
      const text = await b.until(name, () => b.run(`return document.querySelector("#report").innerText`));
      assert(/^Nothing was imported\. /.test(text) && expected.test(text) && /The help below/.test(text), `${name}: ${text}`);
      assert(await b.run(`return document.querySelector("#example").checkVisibility()`), `${name}: help closed`);
      said.push(text);
    }
    return said[0].split("\n")[0];
  });

  await check("no page overflows sideways in a narrow window", async () => {
    await b.go("about:blank");
    await b.size(450, 800);
    for (const page of ["options/options.html", `gate/gate.html?url=${encodeURIComponent("https://www.instagram.com/")}`]) {
      await b.go(base + page);
      await sleep(900);
      await b.run(`for (const d of document.querySelectorAll("details")) d.open = true`);
      const [scroll, client] = await b.run("return [document.documentElement.scrollWidth, document.documentElement.clientWidth]");
      assert(scroll <= client, `${page}: ${scroll} > ${client}`);
    }
    await b.chrome(`Services.prefs.setIntPref("layout.css.prefers-color-scheme.content-override", 0)`);
    await b.type("#typed", "some");
    if (shots) await b.screenshot(`${shots}/gate-narrow-dark.png`);
  });

  await check("the gate works from the keyboard alone", async () => {
    assert((await b.run("return document.activeElement.id")) === "typed", "field not focused");
    const quote = await b.run(`return [...document.querySelectorAll("blockquote")].map(q => q.textContent).join(" ")`);
    await b.clear("#typed");
    await b.type("#typed", quote + KEYS.enter);
    await b.until("picker", () => b.run(`return document.querySelector("#picker").checkVisibility() && document.activeElement.value === "5"`));
    if (shots) await b.screenshot(`${shots}/time-picker-narrow-dark.png`);
  });
} catch (error) {
  await check("test run", () => Promise.reject(error));
} finally {
  await b.quit();
}
finish();
