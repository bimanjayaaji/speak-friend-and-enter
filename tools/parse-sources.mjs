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
    .replace(/\[[A-Z0-9]+\]/g, "") // Aurelius and Epictetus footnote markers: [A], [1]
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

export function parseEpictetus(text) {
  const units = {};
  let chapter = null;
  for (const p of paragraphs(text)) {
    const heading = p.trim().match(/^([IVXL]+)$/);
    if (heading) {
      chapter = roman(heading[1]);
      continue;
    }
    if (/^\s*(FOOTNOTES|Footnotes|Transcriber)/.test(p)) break;
    if (!chapter || /^\s*\[\d+\]/.test(p)) continue;
    units[chapter] = clean(`${units[chapter] ?? ""} ${p}`);
  }
  return units;
}

export function parseDhammapada(text) {
  const units = {};
  let verse = 0;
  for (const p of paragraphs(text)) {
    const m = p.match(/^(\d+)(?:, \d+)*\. /);
    if (m && Number(m[1]) >= verse) {
      verse = Number(m[1]);
      units[verse] = clean(p.replace(/^[\d, ]+\. /, ""));
    }
  }
  return units;
}

export function parseTao(text) {
  // Chapters are separated by two blank lines, sections inside them by one.
  const units = {};
  let chapter = 0;
  for (const block of text.split(/\n(?:[ \t]*\n){2,}/)) {
    const ch = block.match(/^(?:Ch\. )?(\d+)\.\s/);
    if (!ch || Number(ch[1]) !== chapter + 1) continue;
    chapter += 1;
    let section = 1;
    const rest = block.slice(ch[0].length).replace(/^\s*1\.\s/, "");
    for (const p of paragraphs(rest)) {
      const s = p.match(/^(\d+)\.(?:\s|$)/);
      const isNext = s && Number(s[1]) === section + 1;
      if (isNext) section += 1;
      const key = `${chapter}.${section}`;
      units[key] = clean(`${units[key] ?? ""} ${isNext ? p.slice(s[0].length) : p}`);
    }
  }
  return units;
}

export function parseAnalects(text) {
  const units = {};
  for (const part of text.split(/\nBOOK (?=[IVX]+\.)/).slice(1)) {
    const book = roman(part.match(/^[IVX]+/)[0]);
    for (const chunk of part.split(/(?:CHAP\.|CHAPTER) (?=[IVXL]+\.)/).slice(1)) {
      const number = roman(chunk.match(/^[IVXL]+/)[0]);
      units[`${book}.${number}`] = clean(chunk.replace(/^[IVXL]+\./, "").replace(/(^|\s)\d+\. /g, " "));
    }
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
  epictetus: parseEpictetus,
  dhammapada: parseDhammapada,
  tao: parseTao,
  analects: parseAnalects,
  imitation: parseImitation,
};
