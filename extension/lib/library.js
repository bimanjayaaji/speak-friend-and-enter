// The owner's quotes: cleaning, validating, importing and exporting.
import { normalize } from "./text.js";

export const MAX_TEXT = 2000;
export const MAX_SOURCE = 300;
export const MAX_TAGS = 20;
export const MAX_TAG = 40;
export const MAX_QUOTES = 5000;
export const MAX_IMPORT = 5_000_000;
export const FORMAT = "wisdom-gate-quotes";

/** Shown in settings and offered there as a file to edit; the README has the same. */
export const EXAMPLE = `[
  {
    "text": "Write your first quote here.",
    "source": "Who said it, or where it is from",
    "tags": ["time", "focus"]
  },
  {
    "text": "Write your second quote here. Only the text is required."
  }
]
`;

// Control characters and invisible direction marks have no place in a quote.
const tidy = (s) =>
  s
    .normalize("NFC")
    .replace(/[\u200B\u200E\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g, "")
    .replace(/[\p{Cc}\s]+/gu, " ")
    .trim();

/** @returns {{quote: {text, source, tags}} | {error: string}} */
export function checkQuote(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { error: "is not a quote object" };
  const { text, source = "", tags = [] } = input;
  if (typeof text !== "string") return { error: "has no text" };
  if (typeof source !== "string") return { error: "has a source that is not text" };
  if (!Array.isArray(tags) || tags.some((t) => typeof t !== "string")) return { error: "has tags that are not a list of words" };
  const quote = { text: tidy(text), source: tidy(source), tags: [...new Set(tags.map(tidy).filter(Boolean))] };
  if (!normalize(quote.text)) return { error: "has no words to type" };
  if (quote.text.length > MAX_TEXT) return { error: `is longer than ${MAX_TEXT} characters` };
  if (quote.source.length > MAX_SOURCE) return { error: `has a source longer than ${MAX_SOURCE} characters` };
  if (quote.tags.length > MAX_TAGS || quote.tags.some((t) => t.length > MAX_TAG)) {
    return { error: `has too many tags or a tag longer than ${MAX_TAG} characters` };
  }
  return { quote };
}

export const isDuplicate = (text, quotes, exceptId = null) => {
  const key = normalize(text);
  return quotes.some((q) => q.id !== exceptId && normalize(q.text) === key);
};

/** What is wrong with a text that is not JSON, in plain words. */
function jsonProblem(text, error) {
  if (!text.trim()) return "The file is empty.";
  if (!/^\s*[[{]/.test(text)) return "This is not a JSON file. Only JSON can be imported, and it starts with [ or {.";
  // Firefox gives the place where it could not go on; the mistake is there or just before.
  const line = Number(/\bline (\d+)/.exec(error.message)?.[1]);
  const where = line > 1 ? `Look at line ${line} and the line before it` : line ? "Look at line 1" : "Look for a small slip";
  return `The file is not valid JSON. ${where}: a comma, quotation mark or bracket may be missing or one too many.`;
}

/**
 * Reads an exported file, or a plain JSON list of quotes. Throws when the file as a
 * whole is unusable; single bad entries are reported and skipped.
 */
export function readImport(json, existing) {
  if (typeof json !== "string" || json.length > MAX_IMPORT) throw new Error("The file is too large. The limit is 5 million characters.");
  let data;
  try {
    data = JSON.parse(json);
  } catch (error) {
    throw new Error(jsonProblem(json, error));
  }
  const list = Array.isArray(data) ? data : data?.format === FORMAT ? data.quotes : null;
  if (!Array.isArray(list)) throw new Error("The file has no list of quotes. Put all quotes between one [ and one ].");
  const seen = new Set(existing.map((q) => normalize(q.text)));
  const result = { quotes: [], duplicates: 0, invalid: [] };
  list.forEach((item, i) => {
    const { quote, error } = checkQuote(item);
    if (error) return result.invalid.push(`Entry ${i + 1} ${error}.`);
    const key = normalize(quote.text);
    if (seen.has(key)) return (result.duplicates += 1);
    seen.add(key);
    result.quotes.push(quote);
  });
  if (existing.length + result.quotes.length > MAX_QUOTES) throw new Error(`That would be more than ${MAX_QUOTES} quotes.`);
  return result;
}

export const toExport = (quotes) =>
  JSON.stringify({ format: FORMAT, version: 1, quotes: quotes.map(({ text, source, tags }) => ({ text, source, tags })) }, null, 2);
