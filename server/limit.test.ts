import { test } from "node:test";
import assert from "node:assert/strict";
import { overLimit, resetLimits, MAX_KEYS } from "./limit";

test("blocks after max hits and resets after the window", () => {
  resetLimits();
  const t = 1_000_000;
  for (let i = 0; i < 3; i++) assert.equal(overLimit("k", 3, 60_000, true, t), false);
  assert.equal(overLimit("k", 3, 60_000, true, t), true);
  assert.equal(overLimit("k", 3, 60_000, false, t), true, "peek sees the block");
  assert.equal(overLimit("k", 3, 60_000, true, t + 60_001), false, "new window");
});

test("a peek never adds a key", () => {
  resetLimits();
  for (let i = 0; i < MAX_KEYS + 10; i++) overLimit(`peek${i}`, 1, 60_000, false, 0);
  overLimit("victim", 1, 60_000, true, 0);
  assert.equal(overLimit("victim", 1, 60_000, false, 0), true, "victim still blocked");
});

test("a flood of new keys can't wipe a live lockout", () => {
  resetLimits();
  const t = 5_000_000;
  for (let i = 0; i < 10; i++) overLimit("staff-login|admin", 10, 300_000, true, t);
  assert.equal(overLimit("staff-login|admin", 10, 300_000, false, t), true);
  // Fill the map with short windows, then push past the cap once they've ended: they go, the lockout stays.
  for (let i = 0; i < MAX_KEYS - 1; i++) overLimit(`old${i}`, 1, 1, true, t);
  for (let i = 0; i < 1000; i++) overLimit(`new${i}`, 1, 60_000, true, t + 10);
  assert.equal(overLimit("staff-login|admin", 10, 300_000, false, t), true, "lockout survived the flood");
});
