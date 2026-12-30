// The owner's quotes: cleaning, validating, importing and exporting.
import { normalize } from "./text.js";

export const MAX_TEXT = 2000;
export const MAX_SOURCE = 300;
export const MAX_TAGS = 20;
export const MAX_TAG = 40;
export const MAX_QUOTES = 5000;
export const MAX_IMPORT_BYTES = 5_000_000;
export const FORMAT = "wisdom-gate-quotes";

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

/**
 * Reads an exported file, or a plain JSON list of quotes. Throws when the file as a
 * whole is unusable; single bad entries are reported and skipped.
 */
export function readImport(json, existing) {
  if (typeof json !== "string" || json.length > MAX_IMPORT_BYTES) throw new Error("The file is too large (limit 5 MB).");
  let data;
  try {
    data = JSON.parse(json);
  } catch {
    throw new Error("The file is not valid JSON.");
  }
  const list = Array.isArray(data) ? data : data?.format === FORMAT ? data.quotes : null;
  if (!Array.isArray(list)) throw new Error("The file does not contain a Speak Friend and Enter quote list.");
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
