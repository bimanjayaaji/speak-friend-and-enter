import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const read = (path) => readFileSync(new URL(`../extension/${path}`, import.meta.url), "utf8");

/** Runs shared/theme.js in a stand-in page. */
function page({ copy = null, stored, storageFails = false, noLocalStorage = false }) {
  const removed = [];
  const root = { dataset: {}, style: { removeProperty: (name) => { removed.push(name); delete root.style[name]; } } };
  const local = { theme: copy };
  let onChanged;
  vm.runInNewContext(read("shared/theme.js"), {
    console: { error() {} },
    document: { documentElement: root },
    localStorage: {
      getItem: () => { if (noLocalStorage) throw new Error("denied"); return local.theme; },
      setItem: (_, value) => { if (noLocalStorage) throw new Error("denied"); local.theme = value; },
    },
    browser: { storage: {
      local: { get: () => (storageFails ? Promise.reject(new Error("no")) : Promise.resolve({ theme: stored })) },
      onChanged: { addListener: (f) => (onChanged = f) },
    } },
  });
  return { root, local, change: (value) => onChanged({ theme: { newValue: value } }, "local"), settle: () => new Promise((r) => setTimeout(r)) };
}

test("a known choice applies before anything is drawn", () => {
  const { root } = page({ copy: "dark", stored: "dark" });
  assert.equal(root.dataset.theme, "dark");
  assert.equal(root.style.opacity, undefined);
});

test("without a copy the page is held back until the choice is read", async () => {
  for (const options of [{ stored: "light" }, { stored: "light", noLocalStorage: true }]) {
    const p = page(options);
    assert.equal(p.root.style.opacity, "0");
    await p.settle();
    assert.equal(p.root.style.opacity, undefined);
    assert.equal(p.root.dataset.theme, "light");
  }
  const failing = page({ storageFails: true });
  await failing.settle();
  assert.equal(failing.root.style.opacity, undefined, "never stays blank");
});

test("no choice follows Firefox; an outdated copy and unknown values are corrected", async () => {
  const none = page({});
  await none.settle();
  assert.equal(none.root.dataset.theme, undefined);
  assert.equal(none.local.theme, "", "remembered, so the next page is not held back");
  const outdated = page({ copy: "dark", stored: "light" });
  await outdated.settle();
  assert.deepEqual([outdated.root.dataset.theme, outdated.local.theme], ["light", "light"]);
  const odd = page({ copy: "purple", stored: "purple" });
  await odd.settle();
  assert.equal(odd.root.dataset.theme, undefined);
});

test("an open page changes at once", async () => {
  const p = page({ copy: "light", stored: "light" });
  await p.settle();
  p.change("dark");
  assert.deepEqual([p.root.dataset.theme, p.local.theme], ["dark", "dark"]);
});

test("a choice made while storage is being read is not overwritten by the older answer", async () => {
  const p = page({ copy: "light", stored: "light" });
  p.change("dark");
  await p.settle();
  assert.deepEqual([p.root.dataset.theme, p.local.theme], ["dark", "dark"]);
});

test("every page loads the theme first, as a blocking script", () => {
  for (const file of ["gate/gate.html", "popup/popup.html", "options/options.html"]) {
    const html = read(file);
    const at = html.indexOf('<script src="../shared/theme.js"></script>');
    assert.ok(at > 0 && at < html.indexOf("stylesheet") && at < html.indexOf("<body>"), file);
  }
});

test("both palettes have readable contrast", () => {
  const palette = Object.fromEntries([...read("shared/base.css").matchAll(/--([\w-]+): light-dark\((#\w{6}), (#\w{6})\)/g)].map(([, name, ...pair]) => [name, pair]));
  const luminance = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  const pairs = [
    ...["ink", "soft", "accent", "error"].flatMap((c) => [[c, "bg", 4.5], [c, "surface", 4.5]]),
    ["error", "error-bg", 4.5], ["ink", "error-bg", 4.5], ["on-accent", "accent", 4.5],
    ["on-accent", "soft", 3], // knob of a disabled switch
    ["field-line", "bg", 3], ["field-line", "surface", 3], // edges of fields
  ];
  for (const [front, back, least] of pairs) {
    for (const i of [0, 1]) {
      const ratio = contrast(palette[front][i], palette[back][i]);
      assert.ok(ratio >= least, `${["light", "dark"][i]}: ${front} on ${back} is ${ratio.toFixed(2)}, needs ${least}`);
    }
  }
});
