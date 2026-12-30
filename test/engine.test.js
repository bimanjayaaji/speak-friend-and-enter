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
