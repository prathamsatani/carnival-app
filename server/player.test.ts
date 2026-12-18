import { test } from "node:test";
import assert from "node:assert/strict";
import { playerToken, verifyPlayerToken, newPlayerCode, isPlayerCode } from "./player";

test("player tokens verify for 60 s and refuse forgery", () => {
  const t0 = Date.UTC(2026, 11, 25, 20);
  const tok = playerToken("s3cret", 42, t0);
  assert.equal(verifyPlayerToken("s3cret", tok, t0 + 59_000), 42);
  assert.equal(verifyPlayerToken("s3cret", tok, t0 + 61_000), null, "too old");
  assert.equal(verifyPlayerToken("s3cret", tok, t0 - 10_000), null, "from the future");
  assert.equal(verifyPlayerToken("other", tok, t0), null, "wrong secret");
  assert.equal(verifyPlayerToken("s3cret", tok.replace("P.42.", "P.43."), t0), null, "someone else's id");
  assert.equal(verifyPlayerToken("s3cret", "https://x/l/abc", t0), null);
});

test("player codes are 5 unambiguous characters", () => {
  for (let i = 0; i < 200; i++) assert.ok(isPlayerCode(newPlayerCode()));
  assert.equal(isPlayerCode("AB0CD"), false);
});
