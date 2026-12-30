// All rules of the gate, without any browser API. The background script feeds
// it events and stores `state` after each change.
import { checkQuote, isDuplicate, MAX_QUOTES, readImport, toExport } from "./library.js";
import { pickAnother, pickPassage, RECENT_LIMIT, requirement, toEntry, lengthOf } from "./select.js";
import { matches } from "./text.js";
import { createPass, dayKey, isActive, isValidMinutes, MINUTE, needsWarning } from "./time.js";
import { DEFAULT_SITES, domainCovers, findSite, parseDomain } from "./urls.js";

// A typed quote opens the time picker for this long, so passes cannot be saved up.
export const PICKER_LIFETIME = 10 * MINUTE;

// The books an install knew before `booksKnown` was stored.
const FIRST_BOOKS = ["kjv", "aurelius", "epictetus", "analects", "imitation"];

export const emptyState = () => ({
  sites: structuredClone(DEFAULT_SITES),
  passes: {}, // siteId -> pass
  day: { key: "", count: 0 },
  recent: [], // ids of shown quotes, oldest first
  pending: {}, // siteId -> the passage waiting to be typed; survives reloads so reloading cannot shop for a shorter one
  quotes: [],
  booksOff: [], // keys of starter-pack books the gate must not pick from
  booksRemoved: [], // keys of books taken off the list in settings
  booksKnown: null, // keys of the books in the pack when this was saved, to notice new ones
});

export class UserError extends Error {}

export class Engine {
  constructor({ state = {}, starter, now = Date.now, random = Math.random, newId = () => crypto.randomUUID() }) {
    this.state = { ...emptyState(), ...state };
    this.now = now;
    this.random = random;
    this.newId = newId;
    this.works = starter.works;
    this.starter = starter.quotes.map((q) => toEntry({ id: q.id, text: q.text, work: q.work, source: this.#citation(q) }));
    this.#indexOwn();
    this.#meetNewBooks(Object.keys(state).length > 0);
    this.#forgetMissingBooks();
  }

  /**
   * Books an update added start switched on, unless the owner had every book off or
   * removed. Runs before the clean-up, which forgets the choices for missing books.
   */
  #meetNewBooks(installed) {
    const s = this.state;
    const books = Object.keys(this.works);
    const known = s.booksKnown ?? (installed ? FIRST_BOOKS : books);
    if (!known.some((key) => this.isBookOn(key))) s.booksOff = [...s.booksOff, ...books.filter((k) => !known.includes(k))];
    s.booksKnown = books;
  }

  /** Saved data may still name books or passages that an update took out of the pack. */
  #forgetMissingBooks() {
    const passages = new Set(this.starter.map((q) => q.id));
    const exists = (id) => id.startsWith("own:") || passages.has(id);
    const s = this.state;
    s.booksOff = s.booksOff.filter((k) => Object.hasOwn(this.works, k));
    s.booksRemoved = s.booksRemoved.filter((k) => Object.hasOwn(this.works, k));
    s.recent = s.recent.filter(exists);
    s.pending = Object.fromEntries(Object.entries(s.pending).filter(([, p]) => p.verifiedAt || p.parts.every(({ id }) => exists(id))));
  }

  #citation({ work, ref }) {
    const w = this.works[work];
    const translator = w.edition.split(", ")[0];
    return `${[w.author, w.title].filter(Boolean).join(", ")}, ${ref}. ${translator}.`;
  }

  #indexOwn() {
    this.own = this.state.quotes.map(toEntry);
  }

  // ---- sites

  siteFor(url) {
    return findSite(url, this.state.sites);
  }

  #site(id) {
    const site = this.state.sites.find((s) => s.id === id);
    if (!site) throw new UserError("That site is no longer on the list.");
    return site;
  }

  saveSite({ id = null, name, domains }) {
    const parsed = [...new Set((domains ?? []).map(parseDomain))];
    if (!parsed.length || parsed.includes(null)) throw new UserError("Enter a web address such as reddit.com.");
    for (const other of this.state.sites) {
      if (other.id === id) continue;
      const clash = parsed.find((d) => other.domains.some((o) => domainCovers(o, d) || domainCovers(d, o)));
      if (clash) throw new UserError(`${clash} is already covered by ${other.name}.`);
    }
    const label = String(name ?? "").trim().slice(0, 60) || parsed[0];
    if (id) return Object.assign(this.#site(id), { name: label, domains: parsed });
    const site = { id: this.newId(), name: label, domains: parsed };
    this.state.sites.push(site);
    return site;
  }

  removeSite(id) {
    const site = this.#site(id);
    this.state.sites = this.state.sites.filter((s) => s.id !== id);
    delete this.state.passes[id];
    delete this.state.pending[id];
    return site;
  }

  // ---- passes

  passFor(siteId) {
    const pass = this.state.passes[siteId];
    return isActive(pass, this.now()) ? pass : null;
  }

  isBlocked(url) {
    const site = this.siteFor(url);
    return site !== null && !this.passFor(site.id);
  }

  passesToday() {
    return this.state.day.key === dayKey(this.now()) ? this.state.day.count : 0;
  }

  /** Drops finished passes and reports which ones just need the one-minute warning. */
  tick() {
    const expired = [];
    const warn = [];
    for (const [id, pass] of Object.entries(this.state.passes)) {
      if (!isActive(pass, this.now())) {
        delete this.state.passes[id];
        expired.push(id);
      } else if (needsWarning(pass, this.now())) {
        pass.warned = true;
        warn.push(id);
      }
    }
    return { expired, warn };
  }

  endPass(siteId) {
    delete this.state.passes[siteId];
  }

  // ---- books of the starter pack

  isBookRemoved(key) {
    return this.state.booksRemoved.includes(key);
  }

  isBookOn(key) {
    return !this.isBookRemoved(key) && !this.state.booksOff.includes(key);
  }

  #anyBookOn() {
    return Object.keys(this.works).some((key) => this.isBookOn(key));
  }

  /**
   * No book can be used and the owner has no quotes: the whole pack is used, with
   * the books that are off or removed, so there is always something to type.
   */
  usesFallback() {
    return !this.own.length && !this.#anyBookOn();
  }

  #activeStarter() {
    return this.usesFallback() ? this.starter : this.starter.filter((q) => this.isBookOn(q.work));
  }

  /** Books in settings that `key` stands for: one, or with null all of them. */
  #listedBooks(key) {
    const listed = Object.keys(this.works).filter((k) => !this.isBookRemoved(k));
    if (key === null) return listed;
    if (!listed.includes(key)) throw new UserError("That book is not on the list.");
    return [key];
  }

  /**
   * Applies a new choice, unless it would leave nothing to type. Passages waiting for
   * a site not in `openSites` are replaced when their book can no longer be used.
   */
  #chooseBooks(choice, openSites) {
    const { booksOff, booksRemoved } = this.state;
    Object.assign(this.state, choice);
    if (this.usesFallback()) {
      Object.assign(this.state, { booksOff, booksRemoved });
      throw new UserError("Add a quote of your own first. Without one, the gate needs at least one book that is on.");
    }
    for (const [siteId, pending] of Object.entries(this.state.pending)) {
      const works = pending.parts.map((p) => this.starter.find((q) => q.id === p.id)?.work);
      const stale = works.some((work) => work && !this.isBookOn(work));
      if (!stale || pending.verifiedAt || openSites.includes(siteId)) continue;
      // Not shorter than before, so the choice cannot be used to shop for a short one.
      const parts = this.#another(pending);
      if (parts) this.#present(siteId, parts);
      else this.#presentNew(siteId);
    }
  }

  /** Turns one listed book, or with `key` null all of them, on or off. */
  setBook(key, on, openSites = []) {
    const books = this.#listedBooks(key);
    const others = this.state.booksOff.filter((k) => !books.includes(k));
    this.#chooseBooks({ booksOff: on ? others : [...others, ...books] }, openSites);
  }

  /** Takes one listed book, or with `key` null all of them, off the list. The passages stay in the extension. */
  removeBook(key, openSites = []) {
    this.#chooseBooks({ booksRemoved: [...this.state.booksRemoved, ...this.#listedBooks(key)] }, openSites);
  }

  /** Puts all removed books back, switched on. */
  restoreBooks() {
    this.state.booksOff = this.state.booksOff.filter((k) => !this.isBookRemoved(k));
    this.state.booksRemoved = [];
  }

  // ---- the quote as password

  #pools() {
    return { own: this.own, starter: this.#activeStarter(), recent: this.state.recent, random: this.random };
  }

  #another(pending) {
    return pickAnother({ current: pending.parts.map(toEntry), ...this.#pools() });
  }

  #presentNew(siteId) {
    const { min, max } = requirement(this.passesToday());
    const parts = pickPassage({ ...this.#pools(), min, max });
    const pending = this.#present(siteId, parts);
    if (lengthOf(parts) < min) pending.exhausted = true; // even everything together is shorter
    return pending;
  }

  #present(siteId, parts) {
    this.state.pending[siteId] = {
      id: this.newId(),
      day: dayKey(this.now()),
      parts: parts.map(({ id, text, source }) => ({ id, text, source })),
      verifiedAt: null,
    };
    const ids = parts.map((p) => p.id);
    this.state.recent = [...this.state.recent.filter((id) => !ids.includes(id)), ...ids].slice(-RECENT_LIMIT);
    return this.state.pending[siteId];
  }

  #isVerified(pending) {
    if (!pending?.verifiedAt) return false;
    const age = this.now() - pending.verifiedAt;
    return age >= -MINUTE && age < PICKER_LIFETIME;
  }

  /** The passage to type for a site: the waiting one while it is still long enough for today, else a new one. */
  challenge(siteId) {
    this.#site(siteId);
    const pending = this.state.pending[siteId];
    if (pending) {
      if (this.#isVerified(pending)) return pending;
      const longEnough = lengthOf(pending.parts.map(toEntry)) >= requirement(this.passesToday()).min;
      if (!pending.verifiedAt && pending.day === dayKey(this.now()) && (longEnough || pending.exhausted)) return pending;
    }
    return this.#presentNew(siteId);
  }

  swap(siteId) {
    const pending = this.challenge(siteId);
    if (this.#isVerified(pending)) return pending;
    const parts = this.#another(pending);
    if (!parts) throw new UserError("There is no other quote of this length.");
    return this.#present(siteId, parts);
  }

  submit(siteId, challengeId, typed) {
    const pending = this.challenge(siteId);
    if (pending.id !== challengeId) return { ok: false, reason: "changed" };
    if (!matches(pending.parts.map((p) => p.text).join(" "), String(typed))) return { ok: false, reason: "mismatch" };
    pending.verifiedAt ??= this.now();
    return { ok: true };
  }

  startPass(siteId, minutes) {
    this.#site(siteId);
    const running = this.passFor(siteId);
    if (running) return running;
    if (!isValidMinutes(minutes)) throw new UserError("Choose a whole number of minutes from 1 to 60.");
    if (!this.#isVerified(this.state.pending[siteId])) throw new UserError("That took more than ten minutes, so the gate closed again. Please type a quote.");
    delete this.state.pending[siteId];
    const now = this.now();
    this.state.day = { key: dayKey(now), count: this.passesToday() + 1 };
    return (this.state.passes[siteId] = createPass(minutes, now));
  }

  // ---- the owner's quotes

  saveQuote({ id = null, ...input }) {
    const { quote, error } = checkQuote(input);
    if (error) throw new UserError(`The quote ${error}.`);
    if (isDuplicate(quote.text, this.state.quotes, id)) throw new UserError("You already have this quote.");
    if (id) {
      const existing = this.state.quotes.find((q) => q.id === id);
      if (!existing) throw new UserError("That quote no longer exists.");
      Object.assign(existing, quote);
    } else {
      if (this.state.quotes.length >= MAX_QUOTES) throw new UserError(`The limit is ${MAX_QUOTES} quotes.`);
      this.state.quotes.push({ id: `own:${this.newId()}`, ...quote });
    }
    this.#indexOwn();
  }

  removeQuote(id) {
    this.state.quotes = this.state.quotes.filter((q) => q.id !== id);
    this.#indexOwn();
  }

  importQuotes(json) {
    let result;
    try {
      result = readImport(json, this.state.quotes);
    } catch (e) {
      throw new UserError(e.message);
    }
    for (const quote of result.quotes) this.state.quotes.push({ id: `own:${this.newId()}`, ...quote });
    this.#indexOwn();
    return { added: result.quotes.length, duplicates: result.duplicates, invalid: result.invalid };
  }

  exportQuotes() {
    return toExport(this.state.quotes);
  }
}
