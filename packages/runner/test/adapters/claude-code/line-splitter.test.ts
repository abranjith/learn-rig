import { describe, expect, it } from "vitest";
import {
  createLineSplitter,
  createQueue,
} from "../../../src/adapters/claude-code/line-splitter.js";

describe("createLineSplitter", () => {
  it("joins chunks and splits on LF and CRLF", () => {
    const splitter = createLineSplitter();
    expect(splitter.push('{"a":')).toEqual([]);
    expect(splitter.push('1}\r\n{"b":2}\n{"c"')).toEqual(['{"a":1}', '{"b":2}']);
    expect(splitter.push(":3}")).toEqual([]);
    expect(splitter.flush()).toEqual(['{"c":3}']);
    expect(splitter.flush()).toEqual([]);
  });

  it("keeps empty lines for the parser to skip", () => {
    expect(createLineSplitter().push("a\n\nb\n")).toEqual(["a", "", "b"]);
  });

  it("flags a pending line over the limit", () => {
    const splitter = createLineSplitter(10);
    expect(splitter.push("ok\n12345678901")).toEqual(["ok"]);
    expect(splitter.overflow).toBe(true);
    expect(splitter.push("\nmore\n")).toEqual([]);
    expect(splitter.flush()).toEqual([]);
  });

  it("returns only the lines before a complete line over the limit", () => {
    const splitter = createLineSplitter(5);
    expect(splitter.push("a\n123456\nb\n")).toEqual(["a"]);
    expect(splitter.overflow).toBe(true);
  });

  it("accepts a line exactly at the limit", () => {
    const splitter = createLineSplitter(5);
    expect(splitter.push("12345\n")).toEqual(["12345"]);
    expect(splitter.overflow).toBe(false);
  });
});

describe("createQueue", () => {
  it("delivers items in order to a waiting consumer", async () => {
    const queue = createQueue<number>();
    const first = queue.next();
    queue.push(1);
    queue.push(2);
    expect(await first).toBe(1);
    expect(await queue.next()).toBe(2);
  });
});
