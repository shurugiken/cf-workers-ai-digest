import { test } from "node:test";
import assert from "node:assert/strict";
import { constantTimeEqual } from "../worker.js";

test("equal strings compare true", () => {
  assert.equal(constantTimeEqual("s3cret-token", "s3cret-token"), true);
});

test("one differing character compares false", () => {
  assert.equal(constantTimeEqual("s3cret-token", "s3cret-tokeX"), false);
});

test("different lengths compare false", () => {
  assert.equal(constantTimeEqual("short", "much-longer-secret"), false);
});

test("empty candidate compares false against a real secret", () => {
  assert.equal(constantTimeEqual("", "secret"), false);
});

test("both empty compare true", () => {
  assert.equal(constantTimeEqual("", ""), true);
});
