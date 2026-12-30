// A minimal WebDriver client for geckodriver, so the tests need no extra packages.
import { spawn } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

export { sleep };
export const ROOT = fileURLToPath(new URL("../../", import.meta.url));
export const WORK = `${ROOT}e2e-tmp`; // not hidden: Firefox installed as a snap cannot read hidden folders
export const KEYS = { enter: "\uE007", ctrl: "\uE009", null: "\uE000" };

/** Throwaway folder with its own HOME, so no real Firefox profile is ever touched. */
export function freshWorkDir() {
  rmSync(WORK, { recursive: true, force: true });
  for (const dir of ["", "/home", "/profile", "/tmp"]) mkdirSync(WORK + dir, { recursive: true });
}

export async function startBrowser({ geckodriver = "geckodriver", binary, port = 4497, args = [], prefs = {}, ownHome = false }) {
  const env = { ...process.env, ...(ownHome ? { HOME: `${WORK}/home`, TMPDIR: `${WORK}/tmp` } : {}) };
  const child = spawn("nice", [geckodriver, "--port", String(port), "--allow-system-access", "--profile-root", `${WORK}/tmp`], { env, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (d) => (log = (log + d).slice(-20000)));
  const base = `http://127.0.0.1:${port}`;
  const call = async (method, path, body) => {
    const r = await fetch(base + path, { method, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) });
    const { value } = await r.json();
    if (value?.error) throw new Error(`${method} ${path}: ${value.error}: ${value.message}`);
    return value;
  };
  for (let i = 0; ; i++) {
    try {
      await call("GET", "/status");
      break;
    } catch (e) {
      if (i > 50) throw new Error(`geckodriver did not start: ${e.message}\n${log}`);
      await sleep(100);
    }
  }
  let session;
  try {
    session = await call("POST", "/session", {
      capabilities: { alwaysMatch: { pageLoadStrategy: "none", "moz:firefoxOptions": { args: ["-headless", ...args], prefs, ...(binary ? { binary } : {}) } } },
    });
  } catch (e) {
    child.kill();
    throw new Error(`${e.message}\n${log}`);
  }
  const s = `/session/${session.sessionId}`;
  const run = (script, ...a) => call("POST", `${s}/execute/sync`, { script, args: a });
  const browser = {
    version: session.capabilities.browserVersion,
    install: (path, temporary = true) => call("POST", `${s}/moz/addon/install`, { path, temporary }),
    go: (url) => call("POST", `${s}/url`, { url }),
    back: () => call("POST", `${s}/back`, {}),
    url: () => call("GET", `${s}/url`),
    run,
    /** Runs an async function body in the page. */
    runAsync: (body, ...a) =>
      call("POST", `${s}/execute/async`, {
        script: `const done = arguments[arguments.length - 1]; (async (...arguments_) => { ${body} })(...arguments).then((v) => done({ v }), (e) => done({ e: String(e) }));`,
        args: a,
      }).then((r) => {
        if (r.e) throw new Error(r.e);
        return r.v;
      }),
    async chrome(script, ...a) {
      await call("POST", `${s}/moz/context`, { context: "chrome" });
      try {
        return await run(script, ...a);
      } finally {
        await call("POST", `${s}/moz/context`, { context: "content" });
      }
    },
    tabs: () => call("GET", `${s}/window/handles`),
    tab: () => call("GET", `${s}/window`),
    use: (handle) => call("POST", `${s}/window`, { handle }),
    newTab: async () => (await call("POST", `${s}/window/new`, { type: "tab" })).handle,
    closeTab: () => call("DELETE", `${s}/window`),
    size: (width, height) => call("POST", `${s}/window/rect`, { width, height }),
    async find(css) {
      return Object.values(await call("POST", `${s}/element`, { using: "css selector", value: css }))[0];
    },
    click: async (css) => call("POST", `${s}/element/${await browser.find(css)}/click`, {}),
    type: async (css, text) => call("POST", `${s}/element/${await browser.find(css)}/value`, { text }),
    clear: async (css) => call("POST", `${s}/element/${await browser.find(css)}/clear`, {}),
    screenshot: async (file, full = false) => {
      const data = full ? await call("GET", `${s}/moz/screenshot/full`) : await call("GET", `${s}/screenshot`);
      writeFileSync(file, Buffer.from(data, "base64"));
    },
    shootElement: async (css, file) =>
      writeFileSync(file, Buffer.from(await call("GET", `${s}/element/${await browser.find(css)}/screenshot`), "base64")),
    async until(what, check, timeout = 15000) {
      const end = Date.now() + timeout;
      let last;
      do {
        try {
          last = await check();
          if (last) return last;
        } catch (e) {
          last = e.message;
        }
        await sleep(150);
      } while (Date.now() < end);
      throw new Error(`Timed out waiting: ${what} (last: ${last})`);
    },
    async quit() {
      await call("DELETE", s).catch(() => {});
      child.kill();
      await sleep(300);
    },
  };
  return browser;
}

/** The toolbar button as Firefox draws it: icon file and badge. */
export const toolbar = (b) =>
  b.chrome(`
    const node = document.querySelector("#wisdom-gate_wisdom-gate_local-BAP");
    const badge = node.querySelector(".toolbarbutton-badge");
    return {
      icon: node.getAttribute("style").match(/icons\\/[\\w.-]+/)?.[0],
      text: node.getAttribute("badge") ?? "",
      background: badge && getComputedStyle(badge).backgroundColor,
    };`);
export const rgb = (hex) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")})`;

/** Collects results and prints them as they come. */
export function checklist() {
  const failures = [];
  return {
    async check(name, fn) {
      try {
        const note = await fn();
        console.log(`ok    ${name}${typeof note === "string" ? `  (${note})` : ""}`);
      } catch (e) {
        failures.push(name);
        console.log(`FAIL  ${name}\n      ${e.message}`);
      }
    },
    finish() {
      console.log(failures.length ? `\n${failures.length} failed` : "\nall passed");
      process.exitCode = failures.length ? 1 : 0;
    },
  };
}

export const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};
