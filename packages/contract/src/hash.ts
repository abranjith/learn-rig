/**
 * Content hashes (data_model.md §7). A layer's and an overlay's hash cover the normalized body
 * only, never the front matter; a practice item's hash covers `{kind, payload}` only. Hashing
 * uses Web Crypto, so this module runs in Node and in the browser.
 */

/**
 * Normalizes text before hashing: strips a BOM, converts CRLF and CR to LF, applies Unicode
 * NFC, trims trailing whitespace on each line, drops leading and trailing blank lines, and ends
 * with exactly one LF.
 */
export function normalizeText(text: string): string {
  const lines = text
    .replace(/^﻿/, "")
    .replace(/\r\n?/g, "\n")
    .normalize("NFC")
    .split("\n")
    .map((line) => line.replace(/\s+$/u, ""));
  let start = 0;
  while (start < lines.length && lines[start] === "") {
    start += 1;
  }
  let end = lines.length;
  while (end > start && lines[end - 1] === "") {
    end -= 1;
  }
  return `${lines.slice(start, end).join("\n")}\n`;
}

/** JSON with object keys sorted recursively and no whitespace. `undefined` properties are dropped. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortKeys);
  }
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      const child = (value as Record<string, unknown>)[key];
      if (child !== undefined) {
        out[key] = sortKeys(child);
      }
    }
    return out;
  }
  return value;
}

/** `sha256:<hex>` of the UTF-8 bytes of a string. */
export async function sha256(text: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0"));
  return `sha256:${hex.join("")}`;
}

/** Hash of a layer: its body (hunch, beats, cheat sheet), normalized. */
export function hashLayerBody(body: string): Promise<string> {
  return sha256(normalizeText(body));
}

/** Hash of a bridge overlay entry: its body, normalized. */
export function hashOverlayBody(body: string): Promise<string> {
  return sha256(normalizeText(body));
}

/** Hash of a practice item: `{kind, payload}` as canonical JSON. */
export function hashPracticeItem(item: { kind: string; payload: unknown }): Promise<string> {
  return sha256(canonicalJson({ kind: item.kind, payload: item.payload }));
}
