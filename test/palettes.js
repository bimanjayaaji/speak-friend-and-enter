// Reads the palettes from shared/base.css: { forest: { bg: [light, dark], ... }, blue: ... }
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../extension/shared/base.css", import.meta.url), "utf8");
const blocks = [...css.matchAll(/\[data-color="(\w+)"\] \{([^}]*)\}/g)].map(([, name, body]) => [
  name,
  Object.fromEntries([...body.matchAll(/--([\w-]+): light-dark\((#\w{6}), (#\w{6})\)/g)].map(([, key, ...pair]) => [key, pair])),
]);
const forest = Object.fromEntries(blocks).forest;
export const PALETTES = Object.fromEntries(blocks.map(([name, own]) => [name, { ...forest, ...own }]));
export const SET_BY = Object.fromEntries(blocks.map(([name, own]) => [name, Object.keys(own)]));
