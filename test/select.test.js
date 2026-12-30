import assert from "node:assert/strict";
import { test } from "node:test";
import { CEILING, lengthOf, pickAnother, pickPassage, requirement, toEntry } from "../extension/lib/select.js";

const alphabet = "abcdefghijklmnopqrstuvwxyz";
/** Entry of an exact length whose text differs per id. */
const entry = (id, length) => {
  const seed = [...String(id)].reduce((n, c) => n * 31 + c.charCodeAt(0), 7) % 1e9;
  let x = seed;
  let text = "";
  while (text.length < length) text += alphabet[(x = (x * 1103515245 + 12345) % 2147483648) % 26];
  return toEntry({ id, text });
};
const starter = Array.from({ length: 200 }, (_, i) => entry(`s${i}`, 80 + i * 3));
const ids = (parts) => parts.map((p) => p.id);

test("each pass asks for more, up to a ceiling", () => {
  let last = requirement(0);
  assert.equal(last.min, 80);
  for (let n = 1; n < 8; n++) {
    const next = requirement(n);
    assert.ok(next.min >= last.max, `pass ${n + 1} is longer than any passage of pass ${n}`);
    last = next;
  }
  assert.equal(requirement(8).min, CEILING);
  assert.equal(requirement(500).min, CEILING);
});

test("stays in the length range", () => {
  for (let i = 0; i < 300; i++) {
    const length = lengthOf(pickPassage({ own: [], starter, min: 180, max: 230 }));
    assert.ok(length >= 180 && length < 230);
  }
});

test("favours the owner's quotes without using only them", () => {
  const own = Array.from({ length: 8 }, (_, i) => entry(`o${i}`, 90 + i));
  let mine = 0;
  for (let i = 0; i < 1000; i++) mine += pickPassage({ own, starter, min: 80, max: 130 })[0].id.startsWith("o");
  assert.ok(mine > 600 && mine < 800, String(mine));
});

test("avoids recently shown quotes", () => {
  const pool = starter.slice(0, 6);
  const recent = ids(pool.slice(0, 5));
  for (let i = 0; i < 50; i++) assert.deepEqual(ids(pickPassage({ own: [], starter: pool, recent, min: 80, max: 130 })), ["s5"]);
  // All shown: the one shown longest ago.
  assert.deepEqual(ids(pickPassage({ own: [], starter: pool, recent: ids(pool), min: 80, max: 130 })), ["s0"]);
  // A single own quote is not repeated straight away.
  const own = [entry("o", 100)];
  for (let i = 0; i < 100; i++) assert.notDeepEqual(ids(pickPassage({ own, starter, recent: ["o"], min: 80, max: 130 })), ["o"]);
});

test("joins the owner's short quotes when a longer passage is needed", () => {
  const own = [entry("a", 40), entry("b", 45), entry("c", 50)];
  const parts = pickPassage({ own, starter, min: 80, max: 130, random: () => 0.01 });
  assert.ok(parts.length > 1 && ids(parts).every((id) => "abc".includes(id)));
  assert.ok(lengthOf(parts) >= 80 && lengthOf(parts) < 130);
});

test("without a fitting quote: next longer, then joined, then everything", () => {
  assert.deepEqual(ids(pickPassage({ own: [], starter: [entry("x", 300), entry("y", 20)], min: 80, max: 130 })), ["x"]);
  const joined = pickPassage({ own: [], starter: [entry("x", 50), entry("y", 50), entry("z", 50)], min: 90, max: 95 });
  assert.equal(joined.length, 2);
  assert.equal(pickPassage({ own: [], starter: [entry("x", 50), entry("y", 20)], min: 400, max: 450 }).length, 2);
  assert.deepEqual(pickPassage({ own: [], starter: [], min: 80, max: 130 }), []);
});

test("with only a few own quotes: every length works, joined when needed", () => {
  const own = [entry("a", 40), entry("b", 60), entry("c", 70), entry("huge", 1900)];
  for (let n = 0; n < 12; n++) {
    const { min, max } = requirement(n);
    for (let i = 0; i < 20; i++) {
      const parts = pickPassage({ own, starter: [], recent: ids(own), min, max });
      const length = lengthOf(parts);
      if (n < 2) assert.ok(length >= min && length < max, `pass ${n + 1}: ${length}`);
      else assert.deepEqual(ids(parts), ["huge"]);
    }
  }
  assert.deepEqual(ids(pickPassage({ own: [entry("a", 5)], starter: [], recent: ["a"], min: 480, max: 800 })), ["a"]);
});

test("a different quote from a few own ones is joined, changes a part, or does not exist", () => {
  const [a, b, c, d] = [entry("a", 100), entry("b", 60), entry("c", 60), entry("d", 60)];
  assert.deepEqual(ids(pickAnother({ current: [a], own: [a, b, c], starter: [] })).sort(), ["b", "c"]);
  for (let i = 0; i < 30; i++) {
    const parts = pickAnother({ current: [b, c], own: [b, c, d], starter: [] });
    assert.ok(parts.includes(d) && parts.length === 2 && lengthOf(parts) >= 121);
  }
  assert.equal(pickAnother({ current: [b, c], own: [b, c], starter: [] }), null);
  assert.equal(pickAnother({ current: [a], own: [a, b], starter: [] }), null);
  assert.equal(pickAnother({ current: [a], own: [a], starter: [] }), null);
});

test("a different quote is similar in length and never shorter", () => {
  for (const current of starter) {
    const parts = pickAnother({ current: [current], own: [], starter });
    assert.notEqual(parts[0].id, current.id);
    assert.ok(lengthOf(parts) >= current.folded.length);
    if (current.folded.length < 600) assert.ok(lengthOf(parts) <= current.folded.length * 1.2 + 50);
  }
  assert.equal(pickAnother({ current: [entry("x", 300)], own: [], starter: [entry("y", 100)] }), null);
});

test("does not offer part of the passage on screen as a different one", () => {
  const long = entry("long", 200);
  const part = { id: "part", text: long.text.slice(0, 199), folded: `${long.folded}x` };
  assert.equal(pickAnother({ current: [long], own: [], starter: [part] }), null);
});
