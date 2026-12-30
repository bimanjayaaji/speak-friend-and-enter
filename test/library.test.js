import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { checkQuote, EXAMPLE, MAX_IMPORT, MAX_QUOTES, MAX_SOURCE, MAX_TAG, MAX_TAGS, MAX_TEXT, readImport, toExport } from "../extension/lib/library.js";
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

test("an unusable file is explained in plain words", () => {
  const cases = [
    [" \n", /^The file is empty\.$/],
    ["text,source\nHello,Me", /^This is not a JSON file\. Only JSON can be imported/],
    ['[{ "text": "a" ', /^The file is not valid JSON\. .*comma, quotation mark or bracket/],
    ['{ "text": "One quote without a list" }', /^The file has no list of quotes\. .*\[ and one \]/],
    [`["${"x".repeat(MAX_IMPORT)}"]`, /^The file is too large\. The limit is 5 million characters\.$/],
  ];
  for (const [json, message] of cases) assert.throws(() => readImport(json, []), { message });
});

test("the example in settings and the README is the same and imports whole", () => {
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  assert.equal(/```json\n([^]*?)```/.exec(readme)[1], EXAMPLE);
  const { quotes, duplicates, invalid } = readImport(EXAMPLE, []);
  assert.deepEqual([quotes.length, duplicates, invalid], [2, 0, []]);
  assert.ok(quotes[0].source && quotes[0].tags.length && !quotes[1].source && !quotes[1].tags.length, "shows what is optional");
  assert.equal(readImport(EXAMPLE, quotes).duplicates, 2);
});

test("the limits in the help and the README are the ones the import enforces", () => {
  const help = /<details id="import-help">[^]*?<\/details>/.exec(readFileSync(new URL("../extension/options/options.html", import.meta.url), "utf8"))[0];
  const readme = /### Import format[^]*?\n## /.exec(readFileSync(new URL("../README.md", import.meta.url), "utf8"))[0];
  const n = (value) => value.toLocaleString("en-US");
  for (const text of [help, readme].map((t) => t.replace(/<[^>]+>/g, "").replace(/\s+/g, " "))) {
    for (const limit of [`${n(MAX_TEXT)} characters`, `${MAX_SOURCE} characters`, `up to ${MAX_TAGS}`, `${MAX_TAG} characters`, `${n(MAX_QUOTES)} quotes`, `${MAX_IMPORT / 1e6} million characters`]) {
      assert.ok(text.includes(limit), limit);
    }
  }
  const ok = (quote) => !checkQuote({ text: "a", ...quote }).error;
  const tags = (count, length = 3) => Array.from({ length: count }, (_, i) => String(i).padStart(length, "t"));
  assert.deepEqual([ok({ text: "x".repeat(MAX_TEXT) }), ok({ text: "x".repeat(MAX_TEXT + 1) })], [true, false]);
  assert.deepEqual([ok({ source: "x".repeat(MAX_SOURCE) }), ok({ source: "x".repeat(MAX_SOURCE + 1) })], [true, false]);
  assert.deepEqual([ok({ tags: tags(MAX_TAGS, MAX_TAG) }), ok({ tags: tags(MAX_TAGS + 1) }), ok({ tags: tags(1, MAX_TAG + 1) })], [true, false, false]);
  const full = Array.from({ length: MAX_QUOTES - 1 }, (_, i) => ({ text: `quote ${i}` }));
  assert.equal(readImport('[{ "text": "last" }]', full).quotes.length, 1);
  assert.throws(() => readImport('[{ "text": "last" }, { "text": "over" }]', full), /more than 5000 quotes/);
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
