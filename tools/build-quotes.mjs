// Builds extension/data/starter.json from the Project Gutenberg texts in
// .cache/sources and the references listed in tools/selections.json.
//
//   node tools/build-quotes.mjs            build from files already downloaded
//   node tools/build-quotes.mjs --download fetch the missing files first
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { effort } from "../extension/lib/text.js";
import { PARSERS, body, sentences } from "./parse-sources.mjs";

const path = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const works = JSON.parse(await readFile(path("tools/works.json"), "utf8"));
const selections = JSON.parse(await readFile(path("tools/selections.json"), "utf8"));
const sourceUrl = (id) => `https://www.gutenberg.org/cache/epub/${id}/pg${id}.txt`;

/** "Proverbs 3:5-6", "4.3#1-2" (sentences 1 to 2 of section 4.3) or "8.1". */
function resolve(units, ref) {
  const [place, sentenceRange] = ref.split("#");
  const range = place.match(/^(.*[:.])(\d+)-(\d+)$/) ?? place.match(/^()(\d+)-(\d+)$/);
  const keys = [];
  if (range) for (let n = Number(range[2]); n <= Number(range[3]); n++) keys.push(`${range[1]}${n}`);
  else keys.push(place);
  for (const key of keys) if (!units[key]) throw new Error(`No passage ${key}`);
  let text = keys.map((k) => units[k]).join(" ");
  if (sentenceRange) {
    const [from, to = from] = sentenceRange.split("-").map(Number);
    const all = sentences(text);
    if (to > all.length) throw new Error(`${ref}: only ${all.length} sentences`);
    text = all.slice(from - 1, to).join(" ");
  }
  return { text, place };
}

const LABELS = {
  kjv: (p) => p,
  aurelius: (p) => `Book ${p.split(".")[0]}, section ${p.split(".")[1]}`,
  epictetus: (p) => `Chapter ${p}`,
  tao: (p) => `Chapter ${p.split(".")[0]}, section${p.includes("-") ? "s" : ""} ${p.split(".")[1]}`,
  dhammapada: (p) => (p.includes("-") ? `Verses ${p}` : `Verse ${p}`),
  analects: (p) => `Book ${p.split(".")[0]}, chapter ${p.split(".")[1]}`,
  imitation: (p) => `Book ${p.split(".")[0]}, chapter ${p.split(".")[1]}, section ${p.split(".")[2]}`,
};

const out = { works: {}, quotes: [] };
for (const [key, work] of Object.entries(works)) {
  const file = path(`.cache/sources/pg${work.gutenberg}/pg${work.gutenberg}.txt`);
  if (!existsSync(file) && process.argv.includes("--download")) {
    const response = await fetch(sourceUrl(work.gutenberg));
    if (!response.ok) throw new Error(`${response.status} for ${sourceUrl(work.gutenberg)}`);
    await mkdir(path(`.cache/sources/pg${work.gutenberg}`), { recursive: true });
    await writeFile(file, await response.text());
  }
  const raw = (await readFile(file, "utf8")).replace(/\r\n?/g, "\n");
  const units = PARSERS[key](body(raw));
  const { gutenberg, ...info } = work;
  out.works[key] = {
    ...info,
    url: `https://www.gutenberg.org/ebooks/${gutenberg}`,
    file: sourceUrl(gutenberg),
    sha256: createHash("sha256").update(raw).digest("hex"),
  };
  for (const ref of selections[key]) {
    const { text: found, place } = resolve(units, ref);
    let text = found;
    // Legge opens a quotation mark for every numbered paragraph of one speech.
    if (key === "analects") text = text.replace(/(?<=[.?!])' '(?=[A-Z])/g, " ").replace(/(?<=[.?!] )'(?=[A-Z])/g, "");
    if (key === "dhammapada") text = text.replaceAll("`", "'");
    out.quotes.push({ id: `${key}:${ref}`, work: key, ref: LABELS[key](place).replace(/(\d)-(\d)/g, "$1–$2"), text });
  }
}

const seen = new Set();
for (const q of out.quotes) {
  if (seen.has(q.id)) throw new Error(`Duplicate ${q.id}`);
  seen.add(q.id);
  if (/[[\]+_]|\d/.test(q.text)) console.warn(`check markers: ${q.id}: ${q.text}`);
  if (!/[.!?]['"”’)]*$/.test(q.text)) console.warn(`check ending: ${q.id}: …${q.text.slice(-50)}`);
  if (effort(q.text) < 80) console.warn(`short (${effort(q.text)}): ${q.id}`);
}
const bands = {};
for (const q of out.quotes) {
  const band = Math.floor((effort(q.text) - 80) / 50) * 50 + 80;
  bands[band] = (bands[band] ?? 0) + 1;
}
await writeFile(
  path("extension/data/starter.json"),
  `{\n"works": ${JSON.stringify(out.works, null, 1)},\n"quotes": [\n${out.quotes.map((q) => JSON.stringify(q)).join(",\n")}\n]\n}\n`,
);
console.log(`${out.quotes.length} passages; typing length bands:`, bands);
