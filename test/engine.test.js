import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Engine, PICKER_LIFETIME } from "../extension/lib/engine.js";
import { effort } from "../extension/lib/text.js";
import { MINUTE } from "../extension/lib/time.js";

const starter = JSON.parse(readFileSync(new URL("../extension/data/starter.json", import.meta.url)));

function setup(state) {
  const clock = { now: new Date(2026, 4, 5, 12).getTime() };
  let n = 0;
  const make = (s) => new Engine({ state: s, starter, now: () => clock.now, newId: () => `id${++n}` });
  return { clock, engine: make(state), make };
}
const textOf = (c) => c.parts.map((p) => p.text).join(" ");
const open = (engine, site, minutes = 5) => {
  const c = engine.challenge(site);
  assert.deepEqual(engine.submit(site, c.id, textOf(c)), { ok: true });
  return engine.startPass(site, minutes);
};
const YT = "https://www.youtube.com/shorts/x";
const IG = "https://www.instagram.com/";

test("blocked until the quote is typed, then open for the chosen time", () => {
  const { engine, clock } = setup();
  assert.ok(engine.isBlocked(YT));
  assert.throws(() => engine.startPass("youtube", 5));
  const c = engine.challenge("youtube");
  assert.deepEqual(engine.submit("youtube", c.id, "wrong"), { ok: false, reason: "mismatch" });
  assert.throws(() => engine.startPass("youtube", 5));
  engine.submit("youtube", c.id, textOf(c).toUpperCase());
  assert.throws(() => engine.startPass("youtube", 61));
  engine.startPass("youtube", 5);
  assert.equal(engine.isBlocked(YT), false);
  assert.equal(engine.isBlocked("https://youtu.be/x"), false);
  assert.ok(engine.isBlocked(IG), "sites have separate timers");
  clock.now += 4 * MINUTE;
  assert.deepEqual(engine.tick(), { expired: [], warn: ["youtube"] });
  assert.deepEqual(engine.tick(), { expired: [], warn: [] });
  clock.now += MINUTE;
  assert.ok(engine.isBlocked(YT), "blocked by the clock alone, even before a tick");
  assert.deepEqual(engine.tick(), { expired: ["youtube"], warn: [] });
});

test("the sign-in host is neither gated nor a place the gate leads to", () => {
  const { engine } = setup();
  const url = "https://accounts.youtube.com/accounts/SetSID";
  assert.equal(engine.isBlocked(url), false);
  assert.equal(engine.siteFor(url), null, "the background script only accepts addresses that belong to a site");
  assert.ok(engine.isBlocked("https://accounts.youtube.com.www.youtube.com/"));
});

test("a restart neither extends a pass nor loses it", () => {
  const { engine, clock, make } = setup();
  open(engine, "youtube", 10);
  const saved = JSON.stringify(engine.state);
  clock.now += 6 * MINUTE;
  const restarted = make(JSON.parse(saved));
  assert.equal(restarted.isBlocked(YT), false);
  assert.equal(restarted.passFor("youtube").endsAt - clock.now, 4 * MINUTE);
  clock.now += 4 * MINUTE;
  assert.ok(make(JSON.parse(saved)).isBlocked(YT));
});

test("a running pass cannot be extended", () => {
  const { engine } = setup();
  const pass = open(engine, "youtube", 5);
  assert.equal(engine.startPass("youtube", 60).endsAt, pass.endsAt);
});

test("I'm done closes the site at once", () => {
  const { engine } = setup();
  open(engine, "youtube", 30);
  engine.endPass("youtube");
  assert.ok(engine.isBlocked(YT));
});

test("passages get longer through the day, across sites, and start over at midnight", () => {
  const { engine, clock } = setup();
  let last = 0;
  for (let i = 0; i < 8; i++) {
    const site = i % 2 ? "youtube" : "instagram";
    const length = effort(textOf(engine.challenge(site)));
    assert.ok(length > last, `${length} after ${last}`);
    last = length;
    open(engine, site);
    engine.endPass(site);
  }
  assert.equal(engine.passesToday(), 8);
  assert.ok(effort(textOf(engine.challenge("youtube"))) >= 480);
  clock.now = new Date(2026, 4, 6, 0, 0, 1).getTime();
  assert.equal(engine.passesToday(), 0);
  assert.ok(effort(textOf(engine.challenge("youtube"))) < 130);
});

test("a quote left waiting is replaced once it is too short for the day", () => {
  const { engine } = setup();
  const waiting = engine.challenge("youtube");
  open(engine, "instagram");
  assert.deepEqual(engine.submit("youtube", waiting.id, textOf(waiting)), { ok: false, reason: "changed" });
  assert.ok(effort(textOf(engine.challenge("youtube"))) >= 130);
});

test("reloading or restarting keeps the same quote; swapping never shortens it", () => {
  const { engine, make } = setup();
  const first = engine.challenge("youtube");
  assert.equal(engine.challenge("youtube").id, first.id);
  assert.equal(make(JSON.parse(JSON.stringify(engine.state))).challenge("youtube").id, first.id);
  let length = effort(textOf(first));
  for (let i = 0; i < 12; i++) {
    const next = effort(textOf(engine.swap("youtube")));
    assert.ok(next >= length);
    length = next;
  }
});

test("an unused time picker closes after ten minutes", () => {
  const { engine, clock } = setup();
  const c = engine.challenge("youtube");
  engine.submit("youtube", c.id, textOf(c));
  assert.equal(engine.challenge("youtube").id, c.id);
  clock.now += PICKER_LIFETIME;
  assert.throws(() => engine.startPass("youtube", 5));
  assert.notEqual(engine.challenge("youtube").id, c.id);
});

test("site list", () => {
  const { engine } = setup();
  engine.saveSite({ name: "", domains: ["https://www.reddit.com/r/x", "redd.it"] });
  assert.ok(engine.isBlocked("https://old.reddit.com/"));
  assert.equal(engine.siteFor("https://redd.it/1").name, "reddit.com");
  assert.throws(() => engine.saveSite({ name: "dup", domains: ["music.youtube.com"] }), /already covered by YouTube/);
  assert.throws(() => engine.saveSite({ name: "bad", domains: ["nonsense"] }));
  engine.saveSite({ id: "youtube", name: "YT", domains: ["youtube.com"] });
  assert.equal(engine.isBlocked("https://youtu.be/x"), false);
  engine.removeSite("youtube");
  assert.equal(engine.isBlocked(YT), false);
});

test("own quotes", () => {
  const { engine } = setup();
  engine.saveQuote({ text: "Know thyself", tags: ["a", "a"] });
  assert.throws(() => engine.saveQuote({ text: "know THYSELF!" }), /already/);
  const [q] = engine.state.quotes;
  engine.saveQuote({ ...q, text: "Know thyself.", source: "Delphi" });
  assert.equal(engine.state.quotes.length, 1);
  const r = engine.importQuotes(JSON.stringify([{ text: "Know thyself" }, { text: "Nothing in excess" }, {}]));
  assert.deepEqual([r.added, r.duplicates, r.invalid.length], [1, 1, 1]);
  assert.equal(JSON.parse(engine.exportQuotes()).quotes.length, 2);
  engine.removeQuote(q.id);
  assert.equal(engine.state.quotes.length, 1);
});

const books = Object.keys(starter.works);
const workOf = (c) => c.parts.map((p) => p.id.split(":")[0]);

test("existing data without a book choice starts with all books on", () => {
  const { engine } = setup({ quotes: [{ id: "own:1", text: "Know thyself", source: "", tags: [] }], day: { key: "", count: 0 } });
  assert.ok(books.every((k) => engine.isBookOn(k)));
  assert.equal(engine.state.quotes.length, 1);
});

test("passages come only from books that are on, also after a restart and at every length", () => {
  const { engine, make } = setup();
  for (const k of books) if (k !== "walden") engine.setBook(k, false);
  const again = make(JSON.parse(JSON.stringify(engine.state)));
  for (let i = 0; i < 12; i++) {
    assert.ok(workOf(again.challenge("youtube")).every((k) => k === "walden"));
    assert.ok(workOf(again.swap("youtube")).every((k) => k === "walden"));
    open(again, "youtube");
    again.endPass("youtube");
  }
  again.setBook(null, true);
  assert.deepEqual(again.state.booksOff, []);
});

test("the last book stays on until there is an own quote", () => {
  const { engine } = setup();
  assert.throws(() => engine.setBook(null, false), /Add a quote of your own/);
  assert.ok(books.every((k) => engine.isBookOn(k)), "a refused change leaves everything as it was");
  for (const k of books.slice(1)) engine.setBook(k, false);
  assert.throws(() => engine.setBook(books[0], false), /Add a quote of your own/);
  assert.throws(() => engine.removeBook(books[0]), /Add a quote of your own/);
  assert.ok(engine.isBookOn(books[0]) && !engine.isBookRemoved(books[0]));
  assert.throws(() => engine.setBook("nonsense", false));
  engine.saveQuote({ text: "Only this one" });
  engine.setBook(books[0], false);
  assert.equal(engine.usesFallback(), false);
  assert.deepEqual(engine.challenge("youtube").parts.map((p) => p.text), ["Only this one"]);
});

test("one short own quote keeps working for every pass, without a way to lock up", () => {
  const { engine } = setup();
  engine.saveQuote({ text: "Only this one" });
  engine.setBook(null, false);
  for (let i = 0; i < 15; i++) {
    const c = engine.challenge("youtube");
    assert.equal(textOf(c), "Only this one");
    assert.equal(engine.challenge("youtube").id, c.id);
    assert.throws(() => engine.swap("youtube"), /no other quote/);
    open(engine, "youtube");
    engine.endPass("youtube");
  }
});

test("without own quotes and books the whole pack is used until either is back", () => {
  const { engine } = setup();
  engine.saveQuote({ text: "Only this one" });
  engine.setBook(null, false);
  engine.removeQuote(engine.state.quotes[0].id);
  assert.ok(engine.usesFallback());
  assert.ok(effort(textOf(engine.challenge("youtube"))) >= 80);
  open(engine, "youtube");
  engine.saveQuote({ text: "Back again" });
  assert.equal(engine.usesFallback(), false);
  assert.equal(textOf(engine.challenge("instagram")), "Back again");
  engine.removeQuote(engine.state.quotes[0].id);
  engine.setBook("walden", true);
  assert.equal(engine.usesFallback(), false);
  assert.deepEqual(new Set(workOf(engine.swap("instagram"))), new Set(["walden"]));
});

test("turning a book off replaces a waiting passage, unless its gate is open", () => {
  const { engine } = setup();
  const shown = engine.challenge("youtube");
  const hidden = engine.challenge("instagram");
  const length = effort(textOf(hidden));
  for (const k of books) if (k !== "kjv") engine.setBook(k, false, ["youtube"]);
  engine.setBook("walden", true, ["youtube"]);
  engine.setBook("kjv", false, ["youtube"]);
  assert.equal(engine.challenge("youtube").id, shown.id);
  const now = engine.challenge("instagram");
  assert.ok(workOf(now).every((k) => k === "walden"));
  assert.ok(effort(textOf(now)) >= length);
  assert.ok(workOf(engine.swap("youtube")).every((k) => k === "walden"));
});

test("a removed book is never picked, also after a restart; other choices stay", () => {
  const { engine, make } = setup({ booksOff: ["pascal"], quotes: [{ id: "own:1", text: "Mine", source: "", tags: [] }] });
  assert.deepEqual(engine.state.booksRemoved, [], "data from before this choice existed");
  for (const k of books) if (!["walden", "pascal"].includes(k)) engine.removeBook(k);
  const again = make(JSON.parse(JSON.stringify(engine.state)));
  assert.ok(again.isBookRemoved("kjv") && !again.isBookRemoved("pascal") && !again.isBookOn("pascal"));
  for (let i = 0; i < 12; i++) {
    assert.ok(workOf(again.challenge("youtube")).every((k) => k === "walden" || k === "own"));
    open(again, "youtube");
    again.endPass("youtube");
  }
  again.setBook(null, true);
  assert.ok(again.isBookOn("pascal") && again.isBookRemoved("kjv"), "the switch for all books leaves removed ones alone");
  assert.throws(() => again.setBook("kjv", true), /not on the list/);
  assert.throws(() => again.removeBook("kjv"), /not on the list/);
  assert.equal(again.state.quotes.length, 1);
});

test("restoring brings removed books back switched on and keeps other switches", () => {
  const { engine } = setup();
  engine.setBook("kjv", false);
  engine.setBook("walden", false);
  engine.removeBook("kjv");
  engine.removeBook("aurelius");
  engine.restoreBooks();
  assert.deepEqual(engine.state.booksRemoved, []);
  assert.ok(engine.isBookOn("kjv") && engine.isBookOn("aurelius"));
  assert.equal(engine.isBookOn("walden"), false);
});

test("all books can only be removed with an own quote; without one left the pack is a fallback", () => {
  const { engine } = setup();
  assert.throws(() => engine.removeBook(null), /Add a quote of your own/);
  assert.deepEqual(engine.state.booksRemoved, []);
  engine.setBook("walden", false);
  for (const k of books) if (!["walden", "kjv"].includes(k)) engine.removeBook(k);
  assert.throws(() => engine.removeBook("kjv"), /Add a quote/, "a book that is off does not count as usable");
  engine.saveQuote({ text: "Only this one" });
  engine.removeBook(null);
  assert.equal(textOf(engine.challenge("youtube")), "Only this one");
  engine.removeQuote(engine.state.quotes[0].id);
  assert.ok(engine.usesFallback());
  open(engine, "youtube");
  assert.ok(effort(textOf(engine.challenge("youtube"))) >= 130);
  assert.ok(books.every((k) => engine.isBookRemoved(k)), "removed books stay removed");
  engine.restoreBooks();
  assert.ok(books.every((k) => engine.isBookOn(k)));
});

test("removing a book replaces its waiting passage", () => {
  const { engine } = setup();
  engine.challenge("youtube");
  engine.challenge("instagram");
  const shown = engine.state.pending.instagram.id;
  for (const k of books) if (k !== "walden") engine.removeBook(k, ["instagram"]);
  assert.ok(workOf(engine.challenge("youtube")).every((k) => k === "walden"));
  assert.equal(engine.challenge("instagram").id, shown);
});

test("saved data naming books that left the pack is cleaned up", () => {
  const gone = (id) => ({ id, text: "Old words", source: "Gone" });
  const pending = (parts, verifiedAt = null) => ({ id: "p", day: "2026-05-05", parts, verifiedAt });
  const { engine, make } = setup({
    booksOff: ["tao", "epictetus", "kjv"], booksRemoved: ["dhammapada", "analects", "aurelius"],
    recent: ["tao:8.1", "own:1", "epictetus:8", "analects:1.1", "pascal:10"],
    pending: { youtube: pending([gone("epictetus:8")]), instagram: pending([gone("analects:1.1"), gone("own:1")]) },
  });
  assert.deepEqual([engine.state.booksOff, engine.state.booksRemoved, engine.state.recent], [["kjv"], ["aurelius"], ["own:1", "pascal:10"]]);
  assert.deepEqual(engine.state.pending, {});
  for (const site of ["youtube", "instagram"]) {
    assert.ok(workOf(engine.challenge(site)).every((k) => ["imitation", "bennett", "walden", "pascal"].includes(k)));
    open(engine, site);
  }
  engine.restoreBooks();
  assert.deepEqual(books, ["kjv", "aurelius", "imitation", "bennett", "walden", "pascal"]);
  assert.ok(make(JSON.parse(JSON.stringify(engine.state))).isBookOn("aurelius"));
});

test("books added by an update start on, unless every book was off or removed", () => {
  const old = ["kjv", "aurelius", "epictetus", "analects", "imitation"]; // the pack before booksKnown was stored
  const added = ["bennett", "walden", "pascal"];
  const quotes = [{ id: "own:1", text: "Mine", source: "", tags: [] }];
  const on = (engine) => books.filter((k) => engine.isBookOn(k));
  const cases = [
    [undefined, books],
    [{ quotes }, books],
    [{ quotes, booksOff: ["kjv"], booksRemoved: ["aurelius"] }, ["imitation", ...added]],
    [{ quotes, booksOff: old.filter((k) => k !== "epictetus") }, added], // only a book that left was on
    [{ quotes, booksOff: old }, []],
    [{ quotes, booksRemoved: old }, []],
    [{ quotes, booksOff: old.slice(0, 2), booksRemoved: old.slice(2) }, []],
    [{ booksOff: old }, []], // the last own quote was deleted
  ];
  for (const [state, expected] of cases) {
    const { engine, make } = setup(state);
    assert.deepEqual(on(engine), expected, JSON.stringify(state));
    assert.ok(added.every((k) => !engine.isBookRemoved(k)), "new books are on the list");
    const again = make(JSON.parse(JSON.stringify(engine.state)));
    assert.deepEqual(on(again), expected, "the rule runs once");
    assert.deepEqual(again.state.booksOff, engine.state.booksOff);
  }
  // Later choices are kept, and a later update follows the same rule.
  const { engine, make } = setup({ quotes, booksOff: old });
  engine.setBook("walden", true);
  assert.deepEqual(on(make(JSON.parse(JSON.stringify(engine.state)))), ["walden"]);
  const known = books.filter((k) => k !== "pascal");
  assert.equal(setup({ quotes, booksOff: known, booksKnown: known }).engine.isBookOn("pascal"), false);
  assert.equal(setup({ quotes, booksOff: known.slice(1), booksKnown: known }).engine.isBookOn("pascal"), true);
});

test("an update that takes the only usable books away falls back to the rest of the pack", () => {
  for (const choice of [{ booksOff: [...books] }, { booksRemoved: [...books] }]) {
    const { engine } = setup(choice);
    assert.ok(engine.usesFallback());
    assert.ok(effort(textOf(engine.challenge("youtube"))) >= 80);
    open(engine, "youtube");
  }
});
