// Turns Project Gutenberg plain-text files into { reference: passage } maps.
// The files are only ever read as text.

export function body(raw) {
  const text = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const start = text.match(/^\*\*\* START OF .*$/m);
  const end = text.match(/^\*\*\* END OF .*$/m);
  if (!start || !end) throw new Error("Project Gutenberg start/end markers not found");
  return text.slice(start.index + start[0].length, end.index);
}

export function clean(s) {
  return s
    .replace(/\(\d+\)/g, "") // Imitation footnote markers: (1)
    .replace(/\[[A-Z0-9]+\]/g, "") // Aurelius and Pascal footnote markers: [A], [1]
    .replace(/_/g, "") // Gutenberg italics
    .replace(/\s*--+\s*/g, "—")
    .replace(/\s+/g, " ")
    .trim();
}

export function sentences(s) {
  // Break after . ! ? (plus closing quotes) when the next sentence starts with a capital.
  return s.split(/(?<=[.!?]["'”’)]*)\s+(?=["'“‘([]*[A-Z])/);
}

const ROMAN = { I: 1, V: 5, X: 10, L: 50, C: 100 };
export function roman(s) {
  let total = 0;
  for (let i = 0; i < s.length; i++) {
    const v = ROMAN[s[i]];
    total += v < (ROMAN[s[i + 1]] ?? 0) ? -v : v;
  }
  return total;
}

const paragraphs = (s) => s.split(/\n[ \t]*\n/).map((p) => p.replace(/^\n+/, "")).filter((p) => p.trim());

const BIBLE_BOOKS = {
  "The Fifth Book of Moses: Called Deuteronomy": "Deuteronomy",
  "The Book of Joshua": "Joshua",
  "The Book of Job": "Job",
  "The Book of Psalms": "Psalms",
  "The Proverbs": "Proverbs",
  "Ecclesiastes": "Ecclesiastes",
  "The Book of the Prophet Isaiah": "Isaiah",
  "The Lamentations of Jeremiah": "Lamentations",
  "Micah": "Micah",
  "The Gospel According to Saint Matthew": "Matthew",
  "The Gospel According to Saint Mark": "Mark",
  "The Gospel According to Saint Luke": "Luke",
  "The Gospel According to Saint John": "John",
  "The Epistle of Paul the Apostle to the Romans": "Romans",
  "The First Epistle of Paul the Apostle to the Corinthians": "1 Corinthians",
  "The Second Epistle of Paul the Apostle to the Corinthians": "2 Corinthians",
  "The Epistle of Paul the Apostle to the Galatians": "Galatians",
  "The Epistle of Paul the Apostle to the Ephesians": "Ephesians",
  "The Epistle of Paul the Apostle to the Philippians": "Philippians",
  "The Epistle of Paul the Apostle to the Colossians": "Colossians",
  "The First Epistle of Paul the Apostle to the Thessalonians": "1 Thessalonians",
  "The Epistle of Paul the Apostle to the Hebrews": "Hebrews",
  "The General Epistle of James": "James",
  "The First Epistle General of John": "1 John",
};

export function parseBible(text) {
  // Every book title appears in the contents list and again above the book:
  // only the second one is followed (within a few lines) by "1:1 ".
  const units = {};
  const lines = text.split("\n");
  let book = null;
  let buffer = "";
  const flush = () => {
    if (!book) return;
    const parts = buffer.split(/(?:^|\s)(\d+:\d+)\s/);
    for (let i = 1; i < parts.length; i += 2) units[`${book} ${parts[i]}`] = clean(parts[i + 1]);
  };
  for (let i = 0; i < lines.length; i++) {
    const next = lines.slice(i + 1, i + 12).find((l) => /^\d+:\d+ /.test(l));
    const isTitle = /^[A-Z]/.test(lines[i]) && lines[i - 1]?.trim() === "" && next?.startsWith("1:1 ") &&
      !lines.slice(i + 1, i + 12).join("\n").split("1:1 ")[0].match(/[a-z]{3,}.*\n.*[a-z]{3,}.*\n.*[a-z]{3,}/);
    if (isTitle && lines[i].length < 80) {
      flush();
      buffer = "";
      book = BIBLE_BOOKS[lines[i].trim()] ?? (lines[i].trim() === "or" || /preacher/i.test(lines[i]) ? book : null);
      continue;
    }
    buffer += `${lines[i]}\n`;
  }
  flush();
  return units;
}

export function parseAurelius(text) {
  const start = text.lastIndexOf("\nTHE THOUGHTS\n");
  const units = {};
  let book = 0;
  let section = 0;
  for (const p of paragraphs(text.slice(start))) {
    const heading = p.trim().match(/^([IVX]+)\.$/);
    if (heading && roman(heading[1]) === book + 1) {
      book += 1;
      section = 1;
      continue;
    }
    if (!book) continue;
    if (/^\s*INDEX/.test(p)) break;
    if (/^\s+\[?[A-Z]?\]?/.test(p) && /^\s/.test(p)) continue; // indented footnotes and verse
    const m = p.match(/^(\d+)\. /);
    if (m && Number(m[1]) === section + 1) section += 1;
    const key = `${book}.${section}`;
    units[key] = clean(`${units[key] ?? ""} ${p.replace(/^\d+\. /, "")}`);
  }
  return units;
}

/** Chapters of running prose: "3.2" is the second paragraph of chapter 3. Indented verse is left out. */
function numberParagraphs(chapters) {
  const units = {};
  chapters.forEach((chapter, c) => {
    paragraphs(chapter)
      .filter((p) => !/^\s/.test(p))
      .forEach((p, i) => (units[`${c + 1}.${i + 1}`] = clean(p)));
  });
  return units;
}

export function parseBennett(text) {
  // Every chapter opens with its number and its title in capitals; the contents list and the preface come before.
  return numberParagraphs(text.split(/\n[IVX]+\n\n[A-Z' ]+\n/).slice(1));
}

export const WALDEN = [
  "Economy", "Where I Lived, and What I Lived For", "Reading", "Sounds", "Solitude", "Visitors", "The Bean-Field", "The Village", "The Ponds",
  "Baker Farm", "Higher Laws", "Brute Neighbors", "House-Warming", "Former Inhabitants and Winter Visitors", "Winter Animals", "The Pond in Winter",
  "Spring", "Conclusion",
];

export function parseWalden(text) {
  // Only Walden: the file goes on with "On the Duty of Civil Disobedience".
  const end = text.lastIndexOf("\nON THE DUTY OF CIVIL DISOBEDIENCE");
  const starts = WALDEN.map((title) => text.lastIndexOf(`\n${title}\n`, end));
  if (starts.some((at, i) => at < 0 || at <= (starts[i - 1] ?? 0))) throw new Error("Walden: a chapter was not found");
  return numberParagraphs(starts.map((at, i) => text.slice(at + WALDEN[i].length + 2, starts[i + 1] ?? end)));
}

export function parsePascal(text) {
  // Fragments are numbered in the text. T. S. Eliot's introduction comes before, the editor's notes after.
  const units = {};
  let fragment = 0;
  for (const p of paragraphs(text.slice(text.indexOf("\nSECTION I\n"), text.lastIndexOf("\nNOTES\n")))) {
    const m = p.match(/^\s*(\d+)\s*$/);
    if (m) fragment = Number(m[1]);
    else if (fragment && !/^\s*(SECTION|\[\d+\])/.test(p)) units[fragment] = clean(`${units[fragment] ?? ""} ${p.replace(/^_[^_]+_(\[\d+\])?--/, "")}`); // without a run-in title: _Diversion._--
  }
  return units;
}

export function parseImitation(text) {
  const names = ["FIRST", "SECOND", "THIRD", "FOURTH"];
  const units = {};
  names.forEach((name, b) => {
    const start = text.lastIndexOf(`\nTHE ${name} BOOK`);
    const end = b < 3 ? text.lastIndexOf(`\nTHE ${names[b + 1]} BOOK`) : text.length;
    for (const chunk of text.slice(start, end).split(/\nCHAPTER (?=[IVXL]+\n)/).slice(1)) {
      const chapter = roman(chunk.match(/^[IVXL]+/)[0]);
      let section = 1;
      const [, ...rest] = chunk.split(/\n\n\n/); // chapter title, then the text
      for (const p of paragraphs(rest.join("\n\n"))) {
        if (/^\s*\(\d+\)/.test(p)) continue; // footnotes
        const m = p.match(/^(\d+)\. /);
        if (m && Number(m[1]) === section + 1) section += 1;
        const key = `${b + 1}.${chapter}.${section}`;
        units[key] = clean(`${units[key] ?? ""} ${p.replace(/^\d+\. /, "")}`);
      }
    }
  });
  return units;
}

export const PARSERS = {
  kjv: parseBible,
  aurelius: parseAurelius,
  imitation: parseImitation,
  bennett: parseBennett,
  walden: parseWalden,
  pascal: parsePascal,
};
