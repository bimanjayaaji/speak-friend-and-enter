// Which addresses belong to a blocked site.

export const DEFAULT_SITES = [
  { id: "instagram", name: "Instagram", domains: ["instagram.com"] },
  { id: "youtube", name: "YouTube", domains: ["youtube.com", "youtu.be"] },
];

/** Accepts "reddit.com", "www.reddit.com" or a pasted address. Returns the bare domain, or null. */
export function parseDomain(input) {
  const trimmed = String(input ?? "").trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  let url;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol)) return null;
  const host = url.hostname.replace(/\.$/, "").replace(/^www\.(?=.*\.)/, "");
  const label = "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?";
  const valid = new RegExp(`^(?:${label}\\.)+(?!\\d+$)${label}$`);
  return valid.test(host) ? host : null;
}

export const domainCovers = (domain, host) => host === domain || host.endsWith(`.${domain}`);

// Google sign-in for Gmail and others passes through this host. It shows no videos.
// Compared with the whole host name, so nothing below or beside it is exempt.
const EXEMPT_HOSTS = new Set(["accounts.youtube.com"]);

/** The blocked site an address belongs to, or null. Exempt hosts belong to none, so the gate never leads there either. */
export function findSite(address, sites) {
  let url;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (EXEMPT_HOSTS.has(url.hostname)) return null;
  const host = url.hostname.replace(/\.$/, "");
  return sites.find((site) => site.domains.some((d) => domainCovers(d, host))) ?? null;
}

/** Match patterns for the browser's permission, tab and request APIs. */
export const patternsFor = (domains) => domains.map((d) => `*://*.${d}/*`);
