// Choosing a passage of the right length.
//
// Entries are { id, folded, ... } where folded is the forgiving form of the
// text; its length is the typing effort.
import { fold } from "./text.js";

export const FIRST_LENGTH = 80;
export const STEP = 50;
export const CEILING = 480;
export const CEILING_MAX = 800;
export const RECENT_LIMIT = 100;
const MAX_OWN_CHANCE = 0.7;
const OWN_CHANCE_EACH = 0.25;
const MAX_PARTS = 4;

/** Length range [min, max) for the next pass, given how many were taken today. */
export function requirement(passesToday) {
  const min = Math.min(FIRST_LENGTH + STEP * passesToday, CEILING);
  return { min, max: min === CEILING ? CEILING_MAX : min + STEP };
}

export const toEntry = (quote) => ({ ...quote, folded: fold(quote.text).text });

const lengthOf = (parts) => parts.reduce((sum, p) => sum + p.folded.length, 0) + Math.max(parts.length - 1, 0);
const inBand = (min, max) => (e) => e.folded.length >= min && e.folded.length < max;
const overlaps = (a, b) => a.folded.includes(b.folded) || b.folded.includes(a.folded);
const pickOne = (list, random) => list[Math.floor(random() * list.length)];

function shuffled(list, random) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** Joins several entries to reach `min`, as tightly as a few random tries allow. */
function combine(entries, min, max, maxParts, random) {
  let best = null;
  for (let attempt = 0; attempt < 60; attempt++) {
    const parts = [];
    for (const entry of shuffled(entries, random)) {
      if (parts.length === maxParts || lengthOf(parts) >= min) break;
      if (parts.some((p) => overlaps(p, entry)) || lengthOf([...parts, entry]) >= max) continue;
      parts.push(entry);
    }
    const length = lengthOf(parts);
    if (length >= min && (!best || length < lengthOf(best))) best = parts;
  }
  return best;
}

/** Random entry not shown recently; when all were, the one shown longest ago. */
function pickFresh(list, recent, random) {
  const fresh = list.filter((e) => !recent.includes(e.id));
  if (fresh.length) return pickOne(fresh, random);
  return list.reduce((a, b) => (recent.lastIndexOf(a.id) <= recent.lastIndexOf(b.id) ? a : b));
}

/** Joins entries into the length range, from those not shown recently if possible. */
function joinInBand(entries, recent, min, max, maxParts, random) {
  const fresh = entries.filter((e) => !recent.includes(e.id));
  return combine(fresh, min, max, maxParts, random) ?? combine(entries, min, max, maxParts, random);
}

/**
 * @param own the owner's entries @param starter the bundled entries of the books that are on
 * @param recent ids already shown, oldest first
 * @param avoid entries currently on screen, not to be repeated
 * @returns {object[]} one entry, or several to be typed one after the other;
 * empty only when there is nothing to choose from.
 */
export function pickPassage({ own, starter, recent = [], avoid = [], min, max, random = Math.random }) {
  const allowed = (e) => e.folded.length > 0 && !avoid.some((a) => overlaps(a, e));
  const mine = own.filter(allowed);
  const packs = starter.filter(allowed);

  // The owner's quotes come first most of the time. The fewer there are, the
  // gentler the preference, so one quote is not shown over and over.
  const lately = recent.slice(-Math.min(own.length, RECENT_LIMIT));
  const freshMine = mine.filter((e) => !lately.includes(e.id));
  const chance = packs.length ? Math.min(MAX_OWN_CHANCE, OWN_CHANCE_EACH * freshMine.length) : 1;
  if (random() < chance) {
    const singles = freshMine.filter(inBand(min, max));
    if (singles.length) return [pickOne(singles, random)];
    const joined = combine(freshMine, min, max, MAX_PARTS, random);
    if (joined) return joined;
  }

  // Without books the owner's quotes are all there is, shown recently or not.
  const fitting = (packs.length ? packs : mine).filter(inBand(min, max));
  if (fitting.length) return [pickFresh(fitting, recent, random)];

  // Joining a few that fit beats one that is far too long.
  const everything = [...mine, ...packs];
  const joined = joinInBand(everything, recent, min, max, Infinity, random);
  if (joined) return joined;
  const longer = everything.filter((e) => e.folded.length >= min).sort((a, b) => a.folded.length - b.folded.length);
  if (longer.length) return [pickFresh(longer.slice(0, 5), recent, random)];

  // Nothing is long enough: join quotes, or as a last resort use all there is.
  return combine(everything, min, Infinity, Infinity, random) ?? everything;
}

/** Another passage of similar length, never shorter than the current parts. */
export function pickAnother({ current, own, starter, recent = [], random = Math.random }) {
  const min = lengthOf(current);
  const max = Math.max(min + STEP, Math.ceil(min * 1.2));
  const parts = pickPassage({ own, starter, recent, random, avoid: current, min, max });
  if (parts.length && lengthOf(parts) >= min) return parts;
  // Too few others to replace a joined passage as a whole: replace at least one of its parts.
  if (current.length > 1) {
    for (const part of shuffled(current, random)) {
      const others = [...own, ...starter].filter((e) => e.folded.length > 0 && !overlaps(e, part));
      const mixed = joinInBand(others, recent, min, max, Infinity, random) ?? combine(others, min, Infinity, Infinity, random);
      if (mixed) return mixed;
    }
  }
  return null;
}

export { lengthOf };
