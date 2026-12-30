// Forgiving text comparison.
//
// Both the quote and what was typed are folded to a plain form: lower case, no
// accents, punctuation and dashes turned into single spaces, apostrophes
// removed. Each folded character remembers which part of the original it came
// from, so the gate can colour the quote while it is being typed.

const APOSTROPHES = /['’‘‛ʼʻ`´′＇]/u;
const WORD_CHAR = /[\p{L}\p{N}]/u;
const SPECIAL = { ß: "ss", æ: "ae", œ: "oe", ø: "o", ł: "l", đ: "d", ð: "d", þ: "th", ı: "i", ς: "σ" };

function foldChar(char) {
  let out = "";
  for (const c of char.normalize("NFKD").toLowerCase().normalize("NFKD")) {
    if (WORD_CHAR.test(c)) out += SPECIAL[c] ?? c;
  }
  return out;
}

/**
 * @returns {{text: string, map: {start: number, end: number}[]}} the folded text,
 * and for each of its UTF-16 units the range of the original it stands for.
 */
export function fold(original) {
  let text = "";
  const map = [];
  let index = 0;
  let gap = null;
  for (const char of original) {
    const start = index;
    index += char.length;
    if (APOSTROPHES.test(char) || /\p{M}/u.test(char)) continue;
    const folded = foldChar(char);
    if (!folded) {
      gap ??= start;
      continue;
    }
    if (gap !== null && text) {
      text += " ";
      map.push({ start: gap, end: start });
    }
    gap = null;
    for (let i = 0; i < folded.length; i++) map.push({ start, end: index });
    text += folded;
  }
  // A separator at the very end matters while typing: "them " is not a prefix of "theme".
  return { text, map, endsWithGap: gap !== null && text.length > 0 };
}

export const normalize = (s) => fold(s).text;

/** Typing effort of a passage: the length of its folded text. */
export const effort = (s) => fold(s).text.length;

export const matches = (target, typed) => {
  const wanted = normalize(target);
  return wanted.length > 0 && wanted === normalize(typed);
};

const wordAt = (text, index) => {
  const start = text.lastIndexOf(" ", index - 1) + 1;
  const end = text.indexOf(" ", index);
  return text.slice(start, end === -1 ? text.length : end);
};

/**
 * Compares what has been typed so far with the target.
 * `doneTo` and `error.start/end` are positions in the original target string.
 */
export function compare(target, typed) {
  const want = fold(target);
  const got = fold(typed);
  const typedText = got.text + (got.endsWithGap && got.text.length < want.text.length ? " " : "");
  let same = 0;
  while (same < typedText.length && same < want.text.length && typedText[same] === want.text[same]) same++;

  const complete = want.text.length > 0 && got.text === want.text;
  const result = {
    complete,
    matched: same,
    total: want.text.length,
    doneTo: complete ? target.length : same ? want.map[same - 1].end : 0,
    error: null,
  };
  if (same < typedText.length) {
    if (same >= want.text.length) {
      result.error = { kind: "extra", start: target.length, end: target.length, typed: typedText.slice(same).trim() };
    } else {
      // Point at the whole word. When the mismatch is a space in the target, it is the word before it.
      const at = want.text[same] === " " ? Math.max(same - 1, 0) : same;
      const wordStart = want.text.lastIndexOf(" ", at) + 1;
      const nextGap = want.text.indexOf(" ", at);
      const wordEnd = (nextGap === -1 ? want.text.length : nextGap) - 1;
      result.error = {
        kind: "mismatch",
        start: want.map[wordStart].start,
        end: want.map[wordEnd].end,
        word: want.text.slice(0, wordStart).split(" ").length,
        expected: target.slice(want.map[wordStart].start, want.map[wordEnd].end),
        typed: wordAt(typedText, Math.min(wordStart, typedText.length)).trim(),
      };
    }
  }
  return result;
}
