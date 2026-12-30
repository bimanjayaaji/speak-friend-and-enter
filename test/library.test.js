import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { checkQuote, readImport, toExport } from "../extension/lib/library.js";
import { effort } from "../extension/lib/text.js";
import { requirement } from "../extension/lib/select.js";

test("export and import round-trip", () => {
  const quotes = [{ id: "own:1", text: "Know thyself", source: "Delphi", tags: ["short"] }];
  const { quotes: read, duplicates, invalid } = readImport(toExport(quotes), []);
  assert.deepEqual(read, [{ text: "Know thyself", source: "Delphi", tags: ["short"] }]);
  assert.equal(duplicates + invalid.length, 0);
});

test("the names saved data depends on never change", () => {
  const manifest = JSON.parse(readFileSync(new URL("../extension/manifest.json", import.meta.url)));
  assert.equal(manifest.browser_specific_settings.gecko.id, "wisdom-gate@wisdom-gate.local");
  const old = '{"format":"wisdom-gate-quotes","version":1,"quotes":[{"text":"Know thyself","source":"","tags":[]}]}';
  assert.equal(readImport(old, []).quotes.length, 1);
  assert.equal(JSON.parse(toExport([])).format, "wisdom-gate-quotes");
});

test("import skips duplicates and reports bad entries", () => {
  const json = JSON.stringify([
    { text: "New one" }, { text: "“NEW” one!" }, { text: "know, thyself." },
    { text: 5 }, null, "text", { text: "..." }, { text: "x".repeat(2001) }, { text: "ok", tags: "no" }, { text: "fine", source: {} },
  ]);
  const r = readImport(json, [{ id: "1", text: "Know thyself" }]);
  assert.deepEqual(r.quotes.map((q) => q.text), ["New one"]);
  assert.equal(r.duplicates, 2);
  assert.equal(r.invalid.length, 7);
});

test("import rejects unusable files", () => {
  for (const bad of ["", "{", "{}", "5", '{"quotes":[]}', "null"]) assert.throws(() => readImport(bad, []), undefined, bad);
});

test("text is kept as plain text, without control characters", () => {
  const { quote } = checkQuote({ text: "<b>hi</b>\u0000\u202E\n there", extra: 1 });
  assert.deepEqual(quote, { text: "<b>hi</b> there", source: "", tags: [] });
});

test("starter pack: every passage is sourced, typeable, and every length is well stocked", () => {
  const { works, quotes } = JSON.parse(readFileSync(new URL("../extension/data/starter.json", import.meta.url)));
  assert.ok(quotes.length >= 300);
  assert.equal(new Set(quotes.map((q) => q.id)).size, quotes.length);
  for (const w of Object.values(works)) assert.ok(w.edition && /^https:\/\/www\.gutenberg\.org\//.test(w.url) && w.sha256);
  for (const q of quotes) {
    assert.ok(works[q.work] && /\d/.test(q.ref), q.id);
    assert.ok(!/[_[\]<>{}\n]|\s{2}|Gutenberg/.test(q.text), q.id);
    assert.ok(checkQuote({ text: q.text }).quote, q.id);
    assert.equal(checkQuote({ text: q.text }).quote.text, q.text, q.id);
  }
  for (let n = 0; n <= 8; n++) {
    const { min, max } = requirement(n);
    const count = quotes.filter((q) => effort(q.text) >= min && effort(q.text) < max).length;
    assert.ok(count >= 15, `${count} passages for pass ${n + 1}`);
  }
});
