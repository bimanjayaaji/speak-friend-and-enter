// Drives the real extension in the installed Firefox, in a throwaway profile,
// against the real sites (signed out). Takes about 90 seconds: it waits for a
// real one-minute pass to run out.
import { assert, checklist, freshWorkDir, KEYS, ROOT, sleep, startBrowser, WORK } from "./driver.mjs";

const shots = process.argv.includes("--screenshots") ? `${ROOT}docs/screenshots` : null;
const YT = "https://www.youtube.com/";
const IG = "https://www.instagram.com/";
const SIGN_IN = "https://accounts.youtube.com/accounts/CheckConnection";
const { check, finish } = checklist();
freshWorkDir();
const b = await startBrowser({ prefs: { "ui.systemUsesDarkTheme": 0 } });

const isGate = (url) => url.includes("/gate/gate.html?url=");
const atGate = () =>
  b.until("gate", async () => {
    const url = await b.url();
    if (!isGate(url)) throw new Error(`at ${url}`);
    return true;
  });
const quote = () => b.until("a quote", () => b.run(`return document.querySelector("#typing:not([hidden])") && [...document.querySelectorAll("blockquote")].map(q => q.textContent).join(" ")`));
const visible = (css) => b.until(css, () => b.run(`const e = document.querySelector(arguments[0]); return Boolean(e && e.checkVisibility())`, css));
const text = (css) => b.run(`return document.querySelector(arguments[0]).textContent`, css);
/** Types like a person who ignores capitals and punctuation. */
const plain = (s) => s.toLowerCase().replace(/['’‘]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const typeQuote = async () => {
  await b.type("#typed", plain(await quote()));
  await b.type("#typed", KEYS.enter);
  await visible("#picker");
};
const badge = () => b.chrome(`return document.querySelector("#wisdom-gate_wisdom-gate_local-BAP").getAttribute("badge") ?? ""`);
const open = async (url) => {
  await b.use(await b.newTab());
  await b.go(url);
  return b.tab();
};
const shot = (name, full) => shots && b.screenshot(`${shots}/${name}.png`, full);

try {
  console.log(`Firefox ${b.version}`);
  await b.size(1100, 800);
  const first = await b.tab();
  await b.go(YT);
  await b.until("YouTube loads without the extension", async () => (await b.url()).startsWith(YT) && (await b.run("return document.readyState")) === "complete", 30000);
  const signIn = await open(SIGN_IN);
  await b.until("sign-in host", async () => (await b.url()).startsWith("https://accounts.youtube.com/"));
  await b.use(first);
  await b.install(`${ROOT}extension`);

  await check("a tab that was already open goes to the gate", () => atGate());
  await check("accounts.youtube.com is left alone, already open or newly loaded", async () => {
    await b.use(signIn);
    assert((await b.url()) === SIGN_IN, await b.url());
    await b.go(`${SIGN_IN}?again`);
    await b.until("new load", async () => (await b.url()) === `${SIGN_IN}?again`);
    await sleep(500);
    assert((await b.url()) === `${SIGN_IN}?again`, await b.url());
    await b.closeTab();
    await b.use(first);
  });
  const base = (await b.url()).split("gate/gate.html")[0];

  for (const url of [YT + "shorts/abc", IG + "reels/", "https://youtu.be/dQw4w9WgXcQ", "https://m.youtube.com/", "https://x.accounts.youtube.com/"]) {
    await check(`${url} opens the gate`, async () => {
      await b.go("about:blank");
      await b.until("blank page", async () => (await b.url()) === "about:blank");
      await b.go(url);
      await atGate();
      assert(new URL(await b.url()).searchParams.get("url") === url, "original address lost");
    });
  }

  await check("the gate refuses addresses that are not on a gated site", async () => {
    for (const bad of ["https://example.com/", "javascript:alert(1)", "https://youtube.com.example.com/", "https://youtube.com@example.com/", SIGN_IN]) {
      await b.go(`${base}gate/gate.html?url=${encodeURIComponent(bad)}`);
      await b.until(bad, async () => (await text("#title")) === "There is no gate here");
      const replies = await b.runAsync(
        `const out = []; for (const type of ["gate:open", "gate:submit", "gate:start"]) out.push(await browser.runtime.sendMessage({ type, url: arguments_[0], minutes: 5 })); return out;`, bad);
      assert(replies[0].value.site === null && !replies[1].ok && !replies[2].ok, JSON.stringify(replies));
    }
  });

  await b.go(YT + "feed/trending?x=1#top");
  await atGate();
  await check("a wrong quote is refused and the mistake is shown", async () => {
    const words = plain(await quote()).split(" ");
    await shot("gate");
    await b.type("#typed", `${words[0]} ${words[1]} wrongword`);
    const status = await text("#status");
    assert(/^Word 3 should be/.test(status), status);
    await shot("gate-mistake");
    await b.type("#typed", KEYS.enter);
    await sleep(400);
    assert(!(await b.run(`return document.querySelector("#picker").checkVisibility()`)), "picker opened");
    const { value } = await b.runAsync(`const o = await browser.runtime.sendMessage({ type: "gate:open", url: arguments_[0] });
      return browser.runtime.sendMessage({ type: "gate:submit", url: arguments_[0], challengeId: o.value.challenge.id, typed: "wrong" })`, YT);
    assert(value.ok === false, "background accepted a wrong quote");
    const start = await b.runAsync(`return browser.runtime.sendMessage({ type: "gate:start", url: arguments_[0], minutes: 5 })`, YT);
    assert(!start.ok, "background started a pass without a quote");
    return status;
  });

  await check("pasting is blocked", async () => {
    await b.clear("#typed");
    await b.type("#typed", `copied${KEYS.ctrl}ac${KEYS.null}`);
    await b.type("#typed", `x${KEYS.ctrl}v${KEYS.null}`);
    const value = await b.run(`return document.querySelector("#typed").value`);
    assert(value === "x", `field contains "${value}"`);
    assert(/Pasting is off/.test(await text("#notice")), "no explanation");
  });

  await check("no percentage while typing, and no message moves the page", async () => {
    // Where things are with the message, and with it taken out for a moment.
    const layouts = () => b.run(`
      const tops = () => ["h1", "#quote", "#typed", "#hint", "#typing .leave", "#continue", "#swap"].map((s) => Math.round(document.querySelector(s).getBoundingClientRect().top)).join();
      const box = document.querySelector("#messages");
      const shown = tops();
      const kept = [...box.childNodes];
      box.replaceChildren();
      const empty = tops();
      box.replaceChildren(...kept);
      return [shown, empty];`);
    const words = plain(await quote()).split(" ");
    for (const width of [1100, 450]) {
      await b.size(width, 800);
      await b.clear("#typed");
      const steps = [
        ["typing correctly", words.slice(0, 3).join(" "), /^$/],
        ["not finished", words[0] + KEYS.enter, /^Not finished yet/],
        ["nothing typed", KEYS.enter, /^Type the quote first/],
        ["mistake", "x".repeat(60), /^Word 1 should be/],
        ["finished", words.join(" "), /^All words match/],
        ["extra text", `${words.join(" ")} ${"x".repeat(60)}`, /^There is more here/],
        ["paste", null, /^Pasting is off/],
      ];
      for (const [name, keys, expected] of steps) {
        await b.clear("#typed");
        if (keys) await b.type("#typed", keys);
        else await b.run(`document.querySelector("#typed").dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true }))`);
        const shown = await b.run(`return document.querySelector("#messages").innerText.trim()`);
        assert(expected.test(shown), `${name}: "${shown}"`);
        assert(!/%/.test(await b.run("return document.body.innerText")), `${name}: a percentage is shown`);
        const [shownAt, emptyAt] = await layouts();
        assert(shownAt === emptyAt, `${name} at ${width}px moves the page: ${emptyAt} -> ${shownAt}`);
      }
    }
    await b.size(1100, 800);
    await b.clear("#typed");
  });

  await check("closing is the main button, well away from the field; Continue shows when it is ready", async () => {
    const boxes = () => b.run(`return Object.fromEntries(["#typed", "#hint", "#typing .leave", "#continue", "#swap"].map((s) => {
      const e = document.querySelector(s), r = e.getBoundingClientRect(), c = getComputedStyle(e);
      return [s, { left: r.left, top: r.top, right: r.right, bottom: r.bottom, height: r.height, size: parseFloat(c.fontSize), fill: c.backgroundColor, edge: c.borderTopColor, ink: c.color }];
    }))`);
    const place = (all) => JSON.stringify(Object.values(all).map(({ left, top, right, bottom }) => [left, top, right, bottom]));
    const words = plain(await quote());
    const gaps = [];
    for (const width of [1100, 450, 320]) {
      await b.size(width, 800);
      await b.clear("#typed");
      await b.type("#typed", words.slice(0, -1));
      const before = await boxes();
      const { "#typed": field, "#hint": hint, "#typing .leave": close, "#continue": go, "#swap": swap } = before;
      assert(close.left === field.left && close.right === field.right, `${width}: not as wide as the field`);
      assert(close.top >= hint.bottom && go.top > close.bottom, `${width}: wrong order`);
      assert(go.top === swap.top, `${width}: Continue and Different quote are not in one row`);
      assert(close.height > go.height && close.size > go.size && close.fill !== go.fill && go.fill === swap.fill, `${width}: not the main button`);
      assert(close.top - field.bottom >= 60, `${width}: only ${close.top - field.bottom}px below the field`);
      gaps.push(Math.round(close.top - field.bottom));
      await b.type("#typed", words.slice(-1));
      const after = await boxes();
      assert(await b.run(`return document.querySelector("#continue").matches(".ready")`), "not ready");
      assert(after["#continue"].edge === close.fill && after["#continue"].ink === close.fill && go.ink !== close.fill, "Continue does not look ready");
      assert(place(after) === place(before), `${width}: ${place(before)} -> ${place(after)}`);
      await b.type("#typed", " extra");
      assert(!(await b.run(`return document.querySelector("#continue").matches(".ready")`)), "still ready with an extra word");
    }
    await b.size(1100, 800);
    await b.clear("#typed");
    return `${gaps.join(", ")}px between field and button`;
  });

  await check("Tab goes to Close, Continue, Different quote; Enter in the field never closes; the button does", async () => {
    const at = () => b.run(`const e = document.activeElement; return e.id || e.className`);
    const order = [];
    await b.run(`document.querySelector("#typed").focus()`);
    for (const from of ["#typed", "#typing .leave", "#continue"]) {
      await b.type(from, "\uE004");
      order.push(await at());
    }
    assert(order.join() === "leave primary,continue,swap", order.join());
    const here = await b.tab();
    const count = () => b.chrome("return gBrowser.tabs.length");
    const tabs = await count();
    for (const keys of [KEYS.enter, `wrong${KEYS.enter}`]) await b.type("#typed", keys);
    await sleep(300);
    assert((await count()) === tabs && (await at()) === "typed", "Enter left the field or closed the tab");
    await b.clear("#typed");
    await open(IG);
    await visible("#typing");
    assert((await count()) === tabs + 1, "no new tab");
    await b.click("#typing .leave");
    await b.until("closed", async () => (await count()) === tabs);
    await b.use(here);
  });

  await check("a different quote is never shorter, and reloading keeps the quote", async () => {
    const before = plain(await quote());
    await b.click("#swap");
    const after = await b.until("new quote", async () => plain(await quote()) !== before && plain(await quote()));
    assert(after.length >= before.length, `${before.length} -> ${after.length}`);
    await b.go(await b.url());
    await sleep(700);
    assert(plain(await quote()) === after, "reload changed the quote");
    return `${before.length} -> ${after.length} characters`;
  });

  const firstLength = plain(await quote()).length;
  let started;
  await check("the right quote opens the time picker, and the pass leads to the original address", async () => {
    await typeQuote();
    const [edge, fill] = await b.run(`const s = getComputedStyle(document.querySelector("#picker .leave")); return [s.borderTopColor, s.backgroundColor]`);
    assert(!/, 0\)$/.test(edge) && /, 0\)$/.test(fill), `Close is not an outlined button: ${edge}, ${fill}`);
    await shot("time-picker");
    await b.click("#custom");
    await b.type("#custom", "1");
    started = Date.now();
    await b.click("#enter");
    await b.until("YouTube", async () => (await b.url()).startsWith(YT), 20000);
  });

  await check("the badge counts up", async () => {
    const one = await b.until("badge", badge);
    await sleep(2500);
    const two = await badge();
    assert(/^\d+s$/.test(one) && parseInt(two) > parseInt(one), `${one} -> ${two}`);
    return `${one} -> ${two}`;
  });

  const ig = await open(IG);
  await check("the other site stays gated and now needs a longer quote", async () => {
    await atGate();
    assert((await badge()) === "", "badge shown on the gate");
    const length = plain(await quote()).length;
    assert(length >= 130, String(length));
    return `at least ${firstLength > 130 ? 130 : firstLength} -> ${length} characters`;
  });

  await typeQuote();
  await b.click("#presets label:nth-child(2) input");
  await b.click("#enter");
  await b.until("Instagram", async () => (await b.url()).startsWith(IG), 20000);
  const ig2 = await open(IG + "explore/");
  await b.until("second Instagram tab", async () => (await b.url()).startsWith(IG), 20000);
  // Leaves a page in the history that can come back without a request.
  await sleep(1500);
  await b.go("https://example.com/");
  await b.until("example.com", async () => (await b.url()).startsWith("https://example.com"));

  await check("the toolbar popup shows time passed and the chosen length", async () => {
    await b.use(first);
    await b.chrome(`document.querySelector("#wisdom-gate_wisdom-gate_local-BAP").click()`);
    const content = await b.until("popup", () => b.chrome(`const p = document.querySelector("#customizationui-widget-panel, panel[viewId]"); return p?.state === "open" && p.querySelector("browser")?.currentURI.spec`));
    await b.chrome(`document.querySelector("#customizationui-widget-panel").hidePopup()`);
    await b.use(await b.newTab());
    await b.go(`${base}popup/popup.html`);
    await visible("section");
    const all = await b.run(`return document.body.innerText`);
    assert(/Instagram/.test(all) && /of 10 minutes/.test(all) && /YouTube/.test(all) && /of 1 minute,/.test(all), all);
    assert(content.endsWith("popup/popup.html"), content);
    if (shots) await b.shootElement("body", `${shots}/popup.png`);
  });

  await check("“I’m done” sends every tab of that site back to the gate", async () => {
    await b.run(`[...document.querySelectorAll("section")].find(s => s.innerText.includes("Instagram")).querySelector("button").click()`);
    await sleep(800);
    await b.use(ig);
    await atGate();
    await b.use(first);
    assert((await b.url()).startsWith(YT), "the YouTube pass was ended too");
  });

  await check("going back to a page from the history cache is gated", async () => {
    await b.use(ig2);
    await b.back();
    await atGate();
  });

  const second = await open(YT + "feed/history");
  await check("when time is up every tab returns to the gate by itself", async () => {
    await b.until("second YouTube tab", async () => (await b.url()).includes("youtube.com"), 20000);
    assert(Date.now() - started < 55000, "too slow to observe the running pass");
    assert(!isGate(await b.url()), "gated during the pass");
    await b.until("expiry", async () => isGate(await b.url()), 70000);
    const after = (Date.now() - started) / 1000;
    await b.use(first);
    await atGate();
    assert(after > 58 && after < 66, `after ${after}s`);
    return `after ${after.toFixed(1)}s`;
  });
  assert(second, "tab");
} catch (error) {
  await check("test run", () => Promise.reject(error));
} finally {
  await b.quit();
}
finish();
