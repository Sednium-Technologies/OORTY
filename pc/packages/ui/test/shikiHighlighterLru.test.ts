import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_TOKEN_CACHE_BYTES,
  MAX_TOKEN_CACHE_ENTRIES,
  ShikiTokensLruCache,
  estimateTokenizedCodeBytes,
  fnv1aHex,
  getCodeTokensCacheKey,
  highlightCode,
  type TokenizedCode,
} from "../src/lib/shikiHighlighter.js";

function makeTokenizedCode(content: string): TokenizedCode {
  return {
    fg: "#111111",
    bg: "transparent",
    tokens: [[{ content, color: "#222222", offset: 0 }]],
  };
}

function referenceBigIntFnv1a64Hex(input: string): string {
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= BigInt(input.charCodeAt(i));
    hash = (hash * prime) & mask;
  }
  return hash.toString(16).padStart(16, "0");
}

test("shikiHighlighter exports expected LRU bounds", () => {
  assert.equal(MAX_TOKEN_CACHE_ENTRIES, 256);
  assert.equal(MAX_TOKEN_CACHE_BYTES, 8 * 1024 * 1024);
});

test("fnv1aHex computes exact 64-bit FNV-1a hex and avoids prefix/suffix collisions", () => {
  for (const sample of ["", "a", "foobar", "const x = 1;\nconsole.log(x);"]) {
    assert.equal(fnv1aHex(sample), referenceBigIntFnv1a64Hex(sample));
  }

  const sharedPrefix = "import { foo } from './bar';\n".repeat(10); // > 100 chars
  const sharedSuffix = "\nexport default function main() { return 42; }".repeat(5); // > 100 chars
  const fileA = `${sharedPrefix}const value = "alpha";${sharedSuffix}`;
  const fileB = `${sharedPrefix}const value = "bravo";${sharedSuffix}`;

  assert.equal(fileA.length, fileB.length);
  assert.notEqual(fnv1aHex(fileA), fnv1aHex(fileB));
  assert.notEqual(
    getCodeTokensCacheKey(fileA, "typescript", "github-dark"),
    getCodeTokensCacheKey(fileB, "typescript", "github-dark"),
  );
});

test("ShikiTokensLruCache promotes entries on get() and evicts least recently used", () => {
  const cache = new ShikiTokensLruCache(3, 1024 * 1024);

  cache.set("k1", makeTokenizedCode("one"));
  cache.set("k2", makeTokenizedCode("two"));
  cache.set("k3", makeTokenizedCode("three"));
  assert.equal(cache.size, 3);

  // Touch k1 so k2 becomes the least recently used entry
  assert.equal(cache.get("k1")?.tokens[0]?.[0]?.content, "one");

  cache.set("k4", makeTokenizedCode("four"));
  assert.equal(cache.size, 3);
  assert.equal(cache.has("k2"), false);
  assert.equal(cache.has("k1"), true);
  assert.equal(cache.has("k3"), true);
  assert.equal(cache.has("k4"), true);
  assert.deepEqual(Array.from(cache.keys()), ["k3", "k1", "k4"]);
});

test("ShikiTokensLruCache enforces default 256-entry cap", () => {
  const cache = new ShikiTokensLruCache();
  for (let i = 0; i < 300; i += 1) {
    cache.set(`key-${i}`, makeTokenizedCode(`line ${i}`));
  }

  assert.equal(cache.size, 256);
  assert.equal(cache.has("key-0"), false);
  assert.equal(cache.has("key-43"), false);
  assert.equal(cache.has("key-44"), true);
  assert.equal(cache.has("key-299"), true);
});

test("ShikiTokensLruCache enforces byte budget and skips oversized entries", () => {
  const smallEntry = makeTokenizedCode("a".repeat(200));
  const entryBytes = estimateTokenizedCodeBytes(smallEntry);
  // Allow at most 2 entries by byte budget while maxEntries is much larger
  const cache = new ShikiTokensLruCache(100, entryBytes * 2 + 10);

  assert.equal(cache.set("a", smallEntry), true);
  assert.equal(cache.set("b", smallEntry), true);
  assert.equal(cache.size, 2);

  // Inserting "c" must evict "a" to stay within byte budget
  assert.equal(cache.set("c", smallEntry), true);
  assert.equal(cache.size, 2);
  assert.equal(cache.has("a"), false);
  assert.equal(cache.has("b"), true);
  assert.equal(cache.has("c"), true);
  assert.ok(cache.totalBytes <= entryBytes * 2 + 10);

  // Oversized entry exceeding maxBytes is not cached and preserves existing entries
  const oversized = makeTokenizedCode("x".repeat(5000));
  assert.equal(cache.set("huge", oversized), false);
  assert.equal(cache.has("huge"), false);
  assert.equal(cache.size, 2);
});

test("highlightCode returns raw tokens synchronously for plaintext languages", () => {
  const result = highlightCode("hello\nworld", "text");
  assert.ok(result);
  assert.equal(result.fg, "inherit");
  assert.equal(result.bg, "transparent");
  assert.equal(result.tokens.length, 2);
  assert.equal(result.tokens[0]?.[0]?.content, "hello");
  assert.equal(result.tokens[1]?.[0]?.content, "world");
});
