const textEncoder = new TextEncoder();

export function canonicalizeOortyDeviceMigrationJson(value: unknown): string {
  return canonicalJsonValue(value, new Set<object>());
}

function canonicalJsonValue(value: unknown, ancestors: Set<object>): string {
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("canonical JSON requires finite numbers");
    return JSON.stringify(value);
  }
  if (typeof value !== "object") {
    throw new TypeError(`canonical JSON rejects ${typeof value}`);
  }
  if (ancestors.has(value)) throw new TypeError("canonical JSON rejects cycles");
  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      return `[${value.map((item) => canonicalJsonValue(item, ancestors)).join(",")}]`;
    }
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new TypeError("canonical JSON rejects class instances");
    }
    const ownKeys = Reflect.ownKeys(value);
    if (
      ownKeys.some(
        (key) => typeof key !== "string" || !Object.prototype.propertyIsEnumerable.call(value, key),
      )
    ) {
      throw new TypeError("canonical JSON rejects hidden or symbol properties");
    }
    const record = value as Record<string, unknown>;
    const properties = Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJsonValue(record[key], ancestors)}`);
    return `{${properties.join(",")}}`;
  } finally {
    ancestors.delete(value);
  }
}

export async function hashOortyDeviceMigrationJson(value: unknown): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest(
    "SHA-256",
    textEncoder.encode(canonicalizeOortyDeviceMigrationJson(value)),
  );
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
