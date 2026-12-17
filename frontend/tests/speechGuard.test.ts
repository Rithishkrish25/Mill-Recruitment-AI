import { test } from "node:test";
import assert from "node:assert/strict";
import { SpeakOnceGuard } from "../src/lib/speechGuard.ts";

test("same message id is spoken only once", () => {
  const guard = new SpeakOnceGuard();
  assert.equal(guard.tryMark("msg-1"), true);
  assert.equal(guard.tryMark("msg-1"), false);
  assert.equal(guard.tryMark("msg-1"), false);
});

test("different messages each speak once", () => {
  const guard = new SpeakOnceGuard();
  assert.equal(guard.tryMark("welcome"), true);
  assert.equal(guard.tryMark("name-question"), true);
  assert.equal(guard.tryMark("name-confirm"), true);
  assert.equal(guard.tryMark("name-confirm"), false);
});

test("empty id never speaks; reset clears", () => {
  const guard = new SpeakOnceGuard();
  assert.equal(guard.tryMark(""), false);
  assert.equal(guard.tryMark("a"), true);
  guard.reset();
  assert.equal(guard.tryMark("a"), true);
});
