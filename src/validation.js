const {
  embeddingDimensionMismatch,
  invalidArgument,
} = require("./errors");

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MEMORY_KINDS = new Set(["note", "conversation", "summary"]);

function isPlainObject(value) {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.prototype.toString.call(value) === "[object Object]"
  );
}

function requireObject(value, fieldName) {
  if (!isPlainObject(value)) {
    throw invalidArgument(`${fieldName} must be a JSON object`);
  }
  return value;
}

function requireUuid(value, fieldName) {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
    throw invalidArgument(`${fieldName} must be a valid uuid`);
  }
  return value;
}

function requireNonEmptyString(value, fieldName) {
  if (typeof value !== "string" || value.trim() === "") {
    throw invalidArgument(`${fieldName} must be a non-empty string`);
  }
  return value.trim();
}

function normalizeJsonObject(value, fieldName) {
  if (value === undefined || value === null) {
    return {};
  }
  return requireObject(value, fieldName);
}

function requireMemoryKind(value) {
  const kind = requireNonEmptyString(value, "kind");
  if (!MEMORY_KINDS.has(kind)) {
    throw invalidArgument("kind must be one of note, conversation, summary");
  }
  return kind;
}

function normalizeEmbedding(value, fieldName, dimension, options = {}) {
  if ((value === undefined || value === null) && !options.required) {
    return null;
  }

  if (!Array.isArray(value)) {
    throw invalidArgument(`${fieldName} must be an array of numbers`);
  }

  if (value.length !== dimension) {
    throw embeddingDimensionMismatch(dimension);
  }

  return value.map((item, index) => {
    if (typeof item !== "number" || !Number.isFinite(item)) {
      throw invalidArgument(`${fieldName}[${index}] must be a finite number`);
    }
    return item;
  });
}

function normalizeMatchCount(value, defaultValue, maxValue) {
  return normalizeLimit(value, "match_count", defaultValue, maxValue);
}

function normalizeLimit(value, fieldName, defaultValue, maxValue) {
  if (value === undefined || value === null) {
    return defaultValue;
  }

  if (!Number.isInteger(value)) {
    throw invalidArgument(`${fieldName} must be an integer`);
  }

  if (value < 1 || value > maxValue) {
    throw invalidArgument(`${fieldName} must be between 1 and ${maxValue}`);
  }

  return value;
}

module.exports = {
  MEMORY_KINDS,
  isPlainObject,
  requireObject,
  requireUuid,
  requireNonEmptyString,
  normalizeJsonObject,
  requireMemoryKind,
  normalizeEmbedding,
  normalizeMatchCount,
  normalizeLimit,
};
