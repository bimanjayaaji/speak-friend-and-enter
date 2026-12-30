// Connects the rules in lib/engine.js to Firefox.
import { COLORS, knownColor } from "../lib/colors.js";
import { Engine, UserError } from "../lib/engine.js";
import { badgeText, WARNING } from "../lib/time.js";
import { patternsFor } from "../lib/urls.js";

const GATE = browser.runtime.getURL("gate/gate.html");
const REQUIRED = new Set(browser.runtime.getManifest().permissions);
const SWEEP_EVERY = 15; // seconds

let engine;
let missingAccess = false;
let color; // name of the color chosen in settings

// The listener is registered while the script loads, so Firefox holds back
// even the tabs it restores at startup until this script can answer. Only
// hosts the extension has access to are reported, whatever the filter says.
browser.webRequest.onBeforeRequest.addListener(
  async ({ url }) => {
    await ready;
    return engine.isBlocked(url) ? { redirectUrl: gateFor(url) } : {};
  },
  { urls: ["<all_urls>"], types: ["main_frame"] },
  ["blocking"],
);

const ready = (async () => {
  const [stored, starter] = await Promise.all([
    browser.storage.local.get(["state", "color"]),
    fetch(browser.runtime.getURL("data/starter.json")).then((r) => r.json()),
  ]);
  engine = new Engine({ state: stored.state, starter });
  setColor(stored.color);
})();

const gateFor = (url) => `${GATE}?url=${encodeURIComponent(url)}`;
const save = () => browser.storage.local.set({ state: engine.state });

/** Tells open gate, popup and options pages to refresh. */
const announce = () => browser.runtime.sendMessage({ type: "changed" }).catch(() => {});

// ---- tabs

const sendToGate = (tab) => browser.tabs.update(tab.id, { url: gateFor(tab.url), loadReplace: true }).catch(() => {});

/** Sends every open tab of a site without a running pass to the gate. */
async function sweep() {
  const domains = engine.state.sites.filter((s) => !engine.passFor(s.id)).flatMap((s) => s.domains);
  if (!domains.length) return;
  const tabs = await browser.tabs.query({ url: patternsFor(domains) });
  await Promise.all(tabs.filter((t) => engine.isBlocked(t.url)).map(sendToGate));
}

// Catches what never makes a page request: in-page navigation and pages
// brought back from the history cache.
browser.tabs.onUpdated.addListener(
  async (_id, change, tab) => {
    await ready;
    if (change.url && engine.isBlocked(change.url)) await sendToGate({ id: tab.id, url: change.url });
    await updateBadges();
  },
  { properties: ["url"] },
);

// ---- toolbar icon and badge

function setColor(name) {
  color = knownColor(name);
  browser.browserAction.setIcon({ path: browser.runtime.getURL(COLORS[color].icon) }).catch(() => {});
}
browser.storage.onChanged.addListener(async (changes, area) => {
  if (area !== "local" || !changes.color) return;
  await ready;
  setColor(changes.color.newValue);
  await updateBadges();
});

const shownBadges = new Map(); // windowId -> text

async function updateBadges() {
  for (const tab of await browser.tabs.query({ active: true })) {
    const pass = tab.url ? engine.passFor(engine.siteFor(tab.url)?.id) : null;
    const text = pass ? badgeText(pass, Date.now()) : missingAccess ? "!" : "";
    const ending = !pass || pass.endsAt - Date.now() <= WARNING;
    const key = `${text}|${ending}|${color}`;
    if (shownBadges.get(tab.windowId) === key) continue;
    shownBadges.set(tab.windowId, key);
    const { windowId } = tab;
    browser.browserAction.setBadgeBackgroundColor({ color: COLORS[color][ending ? "ending" : "badge"], windowId }).catch(() => {});
    browser.browserAction.setBadgeTextColor({ color: "#ffffff", windowId }).catch(() => {});
    browser.browserAction.setBadgeText({ text, windowId }).catch(() => {});
  }
}

browser.tabs.onActivated.addListener(() => ready.then(updateBadges));
browser.windows.onRemoved.addListener((id) => shownBadges.delete(id));

// ---- clock

const timeOfDay = (ms) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

async function onTick() {
  const { expired, warn } = engine.tick();
  for (const id of warn) {
    const site = engine.state.sites.find((s) => s.id === id);
    browser.notifications
      .create(`warning-${id}`, {
        type: "basic",
        iconUrl: browser.runtime.getURL("icons/icon-96.png"),
        title: `One minute left on ${site.name}`,
        message: `At ${timeOfDay(engine.state.passes[id].endsAt)} its tabs go back to the gate.`,
      })
      .catch(() => {});
  }
  if (expired.length || warn.length) await save();
  if (expired.length) {
    for (const id of expired) browser.notifications.clear(`warning-${id}`);
    await sweep();
    announce();
  }
  await updateBadges();
}

// ---- access to sites

async function refreshAccess() {
  const origins = patternsFor(engine.state.sites.flatMap((s) => s.domains));
  missingAccess = origins.length > 0 && !(await browser.permissions.contains({ origins }));
  await sweep();
  await updateBadges();
  announce();
}

const onAccessChange = () => ready.then(refreshAccess);
browser.permissions.onAdded.addListener(onAccessChange);
browser.permissions.onRemoved.addListener(onAccessChange);

async function dropUnusedAccess(domains) {
  const inUse = new Set(patternsFor(engine.state.sites.flatMap((s) => s.domains)));
  const origins = patternsFor(domains).filter((o) => !inUse.has(o) && !REQUIRED.has(o));
  if (origins.length) await browser.permissions.remove({ origins }).catch(() => {});
}

// ---- requests from the gate, popup and options pages

const activeSite = async () => {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (!tab?.url) return null;
  const gated = tab.url.startsWith(GATE) ? new URL(tab.url).searchParams.get("url") : tab.url;
  return engine.siteFor(gated)?.id ?? null;
};

/** Ids of the sites whose gate is open in some tab. */
const gatedSites = async () => {
  const tabs = await browser.tabs.query({});
  const urls = tabs.filter((t) => t.url?.startsWith(GATE)).map((t) => new URL(t.url).searchParams.get("url"));
  return urls.map((url) => engine.siteFor(url)?.id).filter(Boolean);
};

/** The gate only ever names a URL; it must lie on a blocked site to be used. */
const requireSite = (url) => {
  const site = engine.siteFor(url);
  if (!site) throw new UserError("This address is not on a gated site.");
  return site;
};

const handlers = {
  async "gate:open"({ url }) {
    const site = engine.siteFor(url);
    if (!site) return { site: null };
    if (engine.passFor(site.id)) return { site: { name: site.name }, running: true, url: new URL(url).href };
    const { id, parts, verifiedAt } = engine.challenge(site.id);
    await save();
    return { site: { name: site.name }, challenge: { id, parts, verified: Boolean(verifiedAt) }, passesToday: engine.passesToday() };
  },
  async "gate:swap"({ url }) {
    engine.swap(requireSite(url).id);
    await save();
    announce();
  },
  async "gate:submit"({ url, challengeId, typed }) {
    const result = engine.submit(requireSite(url).id, challengeId, typed);
    await save();
    return result;
  },
  async "gate:start"({ url, minutes }) {
    engine.startPass(requireSite(url).id, minutes);
    await save();
    announce();
    return { url: new URL(url).href };
  },
  async "popup:state"() {
    const current = await activeSite();
    const running = engine.state.sites
      .filter((s) => engine.passFor(s.id))
      .map((s) => ({ id: s.id, name: s.name, ...engine.passFor(s.id) }))
      .sort((a, b) => (b.id === current) - (a.id === current));
    return { running, current: engine.state.sites.find((s) => s.id === current)?.name ?? null, passesToday: engine.passesToday(), missingAccess };
  },
  async "pass:end"({ siteId }) {
    engine.endPass(siteId);
    await save();
    browser.notifications.clear(`warning-${siteId}`);
    await sweep();
    await updateBadges();
    announce();
  },
  async "options:state"() {
    const sites = await Promise.all(
      engine.state.sites.map(async (s) => ({
        ...s,
        running: Boolean(engine.passFor(s.id)),
        access: await browser.permissions.contains({ origins: patternsFor(s.domains) }),
      })),
    );
    const works = Object.entries(engine.works).map(([key, w]) => ({
      ...w, key, on: engine.isBookOn(key), removed: engine.isBookRemoved(key), count: engine.starter.filter((q) => q.work === key).length,
    }));
    return { sites, works, quotes: engine.state.quotes, privateWindows: await browser.extension.isAllowedIncognitoAccess() };
  },
  async "sites:save"({ site }) {
    const before = engine.state.sites.find((s) => s.id === site.id)?.domains ?? [];
    engine.saveSite(site);
    await save();
    await dropUnusedAccess(before);
    await refreshAccess();
  },
  async "sites:remove"({ id }) {
    const { domains } = engine.removeSite(id);
    await save();
    await dropUnusedAccess(domains);
    await refreshAccess();
  },
  async "books:set"({ key, on }) {
    engine.setBook(key, Boolean(on), await gatedSites());
    await save();
    announce();
  },
  async "books:remove"({ key }) {
    engine.removeBook(key, await gatedSites());
    await save();
    announce();
  },
  async "books:restore"() {
    engine.restoreBooks();
    await save();
    announce();
  },
  async "quotes:save"({ quote }) {
    engine.saveQuote(quote);
    await save();
  },
  async "quotes:remove"({ id }) {
    engine.removeQuote(id);
    await save();
  },
  async "quotes:import"({ json }) {
    const result = engine.importQuotes(json);
    await save();
    return result;
  },
  async "quotes:export"() {
    return engine.exportQuotes();
  },
};

browser.runtime.onMessage.addListener((message, sender) => {
  if (!sender.url?.startsWith(browser.runtime.getURL("")) || !Object.hasOwn(handlers, message?.type)) return undefined;
  return (async () => {
    await ready;
    try {
      return { ok: true, value: await handlers[message.type](message) };
    } catch (error) {
      if (!(error instanceof UserError)) console.error(error);
      return { ok: false, error: error instanceof UserError ? error.message : "Something went wrong. Please try again." };
    }
  })();
});

// ---- start

ready.then(async () => {
  await onTick(); // drops passes that ended while Firefox was closed
  await refreshAccess();
  let ticks = 0;
  setInterval(() => {
    onTick();
    // Repeats for tabs that refused to leave, e.g. behind a "leave this page?" question.
    if (++ticks % SWEEP_EVERY === 0) sweep();
  }, 1000);
});
