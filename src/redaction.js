const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE_PATTERN =
  /(?<!\d)(?:\+?86[-\s]?)?1[3-9]\d[-\s]?\d{4}[-\s]?\d{4}(?!\d)/g;

const REDACTED_EMAIL = "[REDACTED_EMAIL]";
const REDACTED_PHONE = "[REDACTED_PHONE]";

function isPhoneLikeKey(key) {
  return /phone|mobile|telephone/i.test(key || "");
}

function redactText(value) {
  if (typeof value !== "string") {
    return value;
  }

  return value
    .replace(EMAIL_PATTERN, REDACTED_EMAIL)
    .replace(PHONE_PATTERN, REDACTED_PHONE);
}

function redactJson(value, key = "") {
  if (typeof value === "string") {
    return redactText(value);
  }

  if (
    typeof value === "number" &&
    Number.isFinite(value) &&
    isPhoneLikeKey(key)
  ) {
    const redactedValue = redactText(String(value));
    return redactedValue === String(value) ? value : redactedValue;
  }

  if (Array.isArray(value)) {
    return value.map((item) => redactJson(item, key));
  }

  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([itemKey, item]) => [
        itemKey,
        redactJson(item, itemKey),
      ])
    );
  }

  return value;
}

function redactCustomerForAgent(customer) {
  if (!customer) {
    return customer;
  }

  return {
    ...customer,
    profile: redactJson(customer.profile || {}),
  };
}

function redactMemoryForAgent(memory) {
  return {
    ...memory,
    content: redactText(memory.content),
    metadata: redactJson(memory.metadata || {}),
  };
}

function redactMemoriesForAgent(memories) {
  return memories.map(redactMemoryForAgent);
}

module.exports = {
  REDACTED_EMAIL,
  REDACTED_PHONE,
  redactText,
  redactJson,
  redactCustomerForAgent,
  redactMemoryForAgent,
  redactMemoriesForAgent,
};
