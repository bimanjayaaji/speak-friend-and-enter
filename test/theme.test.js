import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import { COLORS, knownColor } from "../extension/lib/colors.js";
import { PALETTES, SET_BY } from "./palettes.js";

const read = (path) => readFileSync(new URL(`../extension/${path}`, import.meta.url), "utf8");

/** Runs shared/theme.js in a stand-in page. `copy` and `color.copy` are what localStorage has. */
function page({ copy = null, stored, color = { copy: "" }, storageFails = false, noLocalStorage = false }) {
  const root = { dataset: {}, style: { removeProperty: (name) => delete root.style[name] } };
  const local = { theme: copy, color: color.copy ?? null };
  let onChanged;
  vm.runInNewContext(read("shared/theme.js"), {
    console: { error() {} },
    document: { documentElement: root },
    localStorage: {
      getItem: (name) => { if (noLocalStorage) throw new Error("denied"); return local[name]; },
      setItem: (name, value) => { if (noLocalStorage) throw new Error("denied"); local[name] = value; },
    },
    browser: { storage: {
      local: { get: () => (storageFails ? Promise.reject(new Error("no")) : Promise.resolve({ theme: stored, color: color.stored })) },
      onChanged: { addListener: (f) => (onChanged = f) },
    } },
  });
  const change = (value, name = "theme", area = "local") => onChanged({ [name]: { newValue: value } }, area);
  return { root, local, change, settle: () => new Promise((r) => setTimeout(r)) };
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

test("the color works like the theme and next to it", async () => {
  const known = page({ copy: "dark", stored: "dark", color: { copy: "blue", stored: "blue" } });
  assert.deepEqual({ ...known.root.dataset }, { theme: "dark", color: "blue" });
  assert.equal(known.root.style.opacity, undefined, "drawn at once");
  await known.settle();
  known.change("bronze", "color");
  assert.deepEqual({ ...known.root.dataset }, { theme: "dark", color: "bronze" });
  assert.equal(known.local.color, "bronze");
  known.change("green", "color", "sync");
  assert.equal(known.root.dataset.color, "bronze", "another storage area");

  const updated = page({ copy: "dark", stored: "dark", color: {} }); // first page after the update that brought colors
  assert.equal(updated.root.style.opacity, "0", "held back, the color is not known yet");
  await updated.settle();
  assert.deepEqual([updated.root.style.opacity, updated.root.dataset.color, updated.local.color], [undefined, undefined, ""]);

  const odd = page({ copy: "", color: { copy: "purple", stored: "purple" } });
  assert.equal(odd.root.dataset.color, undefined);
  await odd.settle();
  assert.deepEqual([odd.root.dataset.color, odd.local.color], [undefined, ""]);

  const racing = page({ copy: "light", stored: "dark", color: { copy: "blue", stored: "blue" } });
  racing.change("green", "color");
  await racing.settle();
  assert.deepEqual({ ...racing.root.dataset }, { theme: "dark", color: "green" }, "only the changed choice skips the answer");
});

test("the color names, palettes, icons and badge colors belong together", () => {
  const names = Object.keys(COLORS);
  assert.deepEqual(names, ["forest", "blue", "bronze", "green"]);
  assert.deepEqual(Object.keys(PALETTES), names);
  assert.deepEqual(JSON.parse(read("shared/theme.js").match(/color: (\[.*?\])/)[1]), names);
  const html = read("options/options.html");
  assert.deepEqual([...html.matchAll(/name="color" value="(\w+)"> <span class="swatch" data-color="(\w+)"/g)].map(([, a, b]) => [a, b]), names.map((n) => [n, n]));
  for (const name of names) {
    const { icon, badge, ending } = COLORS[name];
    assert.deepEqual([badge, ending], [PALETTES[name].accent[0], PALETTES[name].error[0]], name);
    assert.ok(read(icon).includes(`fill="${badge}"`), icon);
    assert.ok(SET_BY.forest.every((key) => key.startsWith("error") || SET_BY[name].includes(key)), `${name} sets every color`);
    assert.equal(knownColor(name), name);
  }
  assert.equal(JSON.parse(read("manifest.json")).browser_action.default_icon, COLORS.forest.icon);
  for (const odd of [undefined, null, "", "purple", "toString", 5]) assert.equal(knownColor(odd), "forest");
});

test("every page loads the theme first, as a blocking script", () => {
  for (const file of ["gate/gate.html", "popup/popup.html", "options/options.html"]) {
    const html = read(file);
    const at = html.indexOf('<script src="../shared/theme.js"></script>');
    assert.ok(at > 0 && at < html.indexOf("stylesheet") && at < html.indexOf("<body>"), file);
  }
});

test("all eight palettes have readable contrast", () => {
  const linear = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const luminance = (hex) => linear(hex).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
  const contrast = (a, b) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  /** Difference as seen, whatever the brightness: distance in OKLab times 100. */
  const difference = (...pair) => {
    const [p, q] = pair.map(linear).map(([r, g, b]) => {
      const [l, m, s] = [[0.4122214708, 0.5363325363, 0.0514459929], [0.2119034982, 0.6806995451, 0.1073969566], [0.0883024619, 0.2817188376, 0.6299787005]]
        .map(([x, y, z]) => Math.cbrt(x * r + y * g + z * b));
      return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
    });
    return 100 * Math.hypot(...p.map((v, i) => v - q[i]));
  };
  const pairs = [
    ...["ink", "soft", "accent", "error"].flatMap((c) => [[c, "bg", 4.5], [c, "surface", 4.5]]),
    ["error", "error-bg", 4.5], ["ink", "error-bg", 4.5], ["on-accent", "accent", 4.5],
    ["on-accent", "soft", 3], // knob of a disabled switch
    ["field-line", "bg", 3], ["field-line", "surface", 3], // edges of fields and buttons
  ];
  for (const [name, palette] of Object.entries(PALETTES)) {
    for (const i of [0, 1]) {
      const where = `${name}, ${["light", "dark"][i]}`;
      for (const [front, back, least] of pairs) {
        const ratio = contrast(palette[front][i], palette[back][i]);
        assert.ok(ratio >= least, `${where}: ${front} on ${back} is ${ratio.toFixed(2)}, needs ${least}`);
      }
      for (const [other, { accent }] of Object.entries(PALETTES)) assert.ok(contrast(accent[i], palette.surface[i]) >= 3, `${where}: swatch ${other}`);
      const apart = difference(palette.error[i], palette.accent[i]);
      assert.ok(apart >= 12, `${where}: error and accent differ by ${apart.toFixed(1)}`);
    }
  }
});
