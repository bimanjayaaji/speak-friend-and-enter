import assert from "node:assert/strict";
import { test } from "node:test";
import { compare, effort, matches, normalize } from "../extension/lib/text.js";

test("forgives case, punctuation, quotes, dashes, accents and whitespace", () => {
  const quote = "“Don’t wait,” said Thérèse — the well-known œuvre… begins\tnow!";
  assert.ok(matches(quote, "dont wait said therese the well known oeuvre begins now"));
  assert.ok(matches(quote, "\"DON'T  WAIT\" said Therese -- the well–known oeuvre begins now."));
  assert.equal(normalize("  A --  b  "), "a b");
});

test("composed and decomposed accents are equal", () => {
  assert.ok(matches("caf\u00e9", "cafe\u0301"));
});

test("words must match", () => {
  const quote = "Look within. Within is the fountain of good";
  for (const wrong of ["", "look within", "look within within is the fountain of god", "look within within is the fountain of good good", "lookwithin within is the fountain of good", "within look within is the fountain of good"]) {
    assert.equal(matches(quote, wrong), false, wrong);
  }
});

test("a quote without words never matches", () => {
  assert.equal(matches("…", ""), false);
  assert.equal(matches("", ""), false);
});

test("non-Latin scripts work", () => {
  assert.ok(matches("千里之行，始於足下。", "千里之行 始於足下"));
  assert.equal(matches("千里之行，始於足下。", "千里之行"), false);
});

test("progress follows the original text", () => {
  const target = "“Be still,” he said.";
  const r = compare(target, "be still");
  assert.equal(r.error, null);
  assert.equal(r.complete, false);
  assert.equal(target.slice(0, r.doneTo), "“Be still");
  assert.equal(compare(target, "be still he said").complete, true);
  assert.equal(compare(target, "be still he said. ").complete, true);
  assert.equal(compare(target, "").matched, 0);
});

test("a mistake names the word, what was expected and what was typed", () => {
  const target = "The journey of a thousand li";
  const { error } = compare(target, "the jorney");
  assert.deepEqual([error.word, error.expected, error.typed], [2, "journey", "jorney"]);
  assert.equal(target.slice(error.start, error.end), "journey");
});

test("a word ended too early or run on is a mistake at that word", () => {
  assert.equal(compare("a theme song", "a them ").error.expected, "theme");
  assert.equal(compare("a theme song", "a themes").error.expected, "theme");
  assert.equal(compare("a theme song", "a theme").error, null);
  assert.equal(compare("one two", "one two three").error.kind, "extra");
});

test("effort ignores punctuation", () => {
  assert.equal(effort("a — b!"), 3);
});
