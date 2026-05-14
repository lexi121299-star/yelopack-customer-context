const test = require("node:test");
const assert = require("node:assert/strict");
const {
  normalizeEmbedding,
  normalizeLimit,
  normalizeMatchCount,
  requireMemoryKind,
  requireUuid,
} = require("../src/validation");

test("requireUuid accepts uuid-shaped values", () => {
  assert.equal(
    requireUuid("9c1c4f84-4b22-4b1d-96df-0c1d5f1f1111", "org_id"),
    "9c1c4f84-4b22-4b1d-96df-0c1d5f1f1111"
  );
});

test("requireUuid rejects malformed values", () => {
  assert.throws(() => requireUuid("customer_1", "customer_id"), {
    code: "INVALID_ARGUMENT",
  });
});

test("requireMemoryKind enforces the MVP whitelist", () => {
  assert.equal(requireMemoryKind("note"), "note");
  assert.throws(() => requireMemoryKind("task"), {
    code: "INVALID_ARGUMENT",
  });
});

test("normalizeEmbedding enforces dimension", () => {
  assert.deepEqual(normalizeEmbedding([0.1, 0.2], "embedding", 2), [0.1, 0.2]);
  assert.throws(() => normalizeEmbedding([0.1], "embedding", 2), {
    code: "EMBEDDING_DIMENSION_MISMATCH",
  });
});

test("normalizeMatchCount uses default and max", () => {
  assert.equal(normalizeMatchCount(undefined, 8, 20), 8);
  assert.equal(normalizeMatchCount(20, 8, 20), 20);
  assert.throws(() => normalizeMatchCount(21, 8, 20), {
    code: "INVALID_ARGUMENT",
  });
});

test("normalizeLimit supports named integer limits", () => {
  assert.equal(normalizeLimit(undefined, "memory_limit", 8, 20), 8);
  assert.equal(normalizeLimit(3, "memory_limit", 8, 20), 3);
  assert.throws(() => normalizeLimit(0, "memory_limit", 8, 20), {
    code: "INVALID_ARGUMENT",
  });
});
