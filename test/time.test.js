import assert from "node:assert/strict";
import { test } from "node:test";
import { badgeText, clockText, createPass, dayKey, elapsed, isActive, isValidMinutes, MINUTE, needsWarning } from "../extension/lib/time.js";

const T = 1_800_000_000_000;

test("a pass runs until its wall-clock end", () => {
  const pass = createPass(5, T);
  assert.ok(isActive(pass, T));
  assert.ok(isActive(pass, T + 5 * MINUTE - 1));
  assert.equal(isActive(pass, T + 5 * MINUTE), false);
  assert.equal(isActive(undefined, T), false);
});

test("setting the clock back ends the pass, a small correction does not", () => {
  const pass = createPass(5, T);
  assert.ok(isActive(pass, T - 5_000));
  assert.equal(isActive(pass, T - 10 * MINUTE), false);
});

test("warns once, in the last minute", () => {
  const pass = createPass(5, T);
  assert.equal(needsWarning(pass, T + 4 * MINUTE - 1), false);
  assert.ok(needsWarning(pass, T + 4 * MINUTE));
  assert.equal(needsWarning({ ...pass, warned: true }, T + 4 * MINUTE), false);
  assert.equal(needsWarning(pass, T + 5 * MINUTE), false);
  assert.equal(needsWarning(createPass(1, T), T + 1), false);
});

test("the badge shows time passed", () => {
  const pass = createPass(60, T);
  assert.equal(badgeText(pass, T), "0s");
  assert.equal(badgeText(pass, T + 59_999), "59s");
  assert.equal(badgeText(pass, T + MINUTE), "1m");
  assert.equal(badgeText(pass, T + 59.5 * MINUTE), "59m");
  assert.equal(elapsed(pass, T + 99 * MINUTE), 60 * MINUTE);
  assert.equal(clockText(247_900), "4:07");
});

test("minutes", () => {
  for (const ok of [1, 5, 60]) assert.ok(isValidMinutes(ok));
  for (const bad of [0, -5, 61, 2.5, NaN, "5", null, Infinity]) assert.equal(isValidMinutes(bad), false);
});

test("days change at local midnight", () => {
  assert.notEqual(dayKey(new Date(2026, 0, 1, 23, 59, 59).getTime()), dayKey(new Date(2026, 0, 2).getTime()));
  assert.equal(dayKey(new Date(2026, 0, 2).getTime()), "2026-01-02");
});
