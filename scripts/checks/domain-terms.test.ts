import { describe, expect, it } from "vitest";
import {
  checkDomainTerms,
  type DomainTermsConfig,
  domainTermsConfigSchema,
  tokenizeWord,
} from "./domain-terms.ts";

const config: DomainTermsConfig = domainTermsConfigSchema.parse({
  terms: ["aws", "ec2", "s3", "spanish"],
  scan: ["packages/*/src/**", "apps/*/src/**"],
  exclude: ["**/*.test.ts", "**/test/**"],
});

const file = (path: string, text: string) => ({ path, text });
const SRC = "packages/runner/src/index.ts";

describe("tokenizeWord", () => {
  it.each([
    ["awsRegion", ["aws", "region"]],
    ["AwsRegion", ["aws", "region"]],
    ["AWS", ["aws"]],
    ["EC2Instance", ["ec2", "instance"]],
    ["S3Bucket", ["s3", "bucket"]],
    ["s3", ["s3"]],
    ["ec2x", ["ec2x"]],
    ["HTMLParser", ["html", "parser"]],
    ["", []],
  ])("%s → %j", (word, tokens) => {
    expect(tokenizeWord(word)).toEqual(tokens);
  });
});

describe("checkDomainTerms", () => {
  it.each([
    "export const awsRegion = 1;",
    "const AWS_REGION = 1;",
    'load("aws-mini");',
    "// Explains how AWS works",
    "type SpanishVerb = string;",
    "const bucket = new S3Bucket();",
  ])("flags %s", (line) => {
    const violations = checkDomainTerms([file(SRC, line)], config);
    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatchObject({ check: "domain-terms", file: SRC, line: 1 });
  });

  it.each([
    "const draws = laws + thaws;",
    "const ec2x = 1;",
    "const awsome = 1;",
    "const sAndBox = 3;",
  ])("does not flag %s", (line) => {
    expect(checkDomainTerms([file(SRC, line)], config)).toEqual([]);
  });

  it("reports 1-based line numbers across LF and CRLF files", () => {
    const lf = checkDomainTerms([file(SRC, "a\nb\nconst aws = 1;")], config);
    const crlf = checkDomainTerms([file(SRC, "a\r\nb\r\nconst aws = 1;")], config);
    expect(lf[0]?.line).toBe(3);
    expect(crlf[0]?.line).toBe(3);
  });

  it("reports each term once per line but every term on the line", () => {
    const violations = checkDomainTerms([file(SRC, "aws aws AWS spanish")], config);
    expect(violations.map((violation) => violation.message)).toEqual([
      expect.stringContaining('"aws"'),
      expect.stringContaining('"spanish"'),
    ]);
  });

  it("names the matched word", () => {
    expect(checkDomainTerms([file(SRC, "x = awsRegion;")], config)[0]?.match).toBe("awsRegion");
  });

  it.each([
    "packages/runner/src/index.test.ts",
    "apps/cli/test/main.test.ts",
    "apps/cli/test/helpers.ts",
    "fixtures/rigs/aws-mini/rig.yaml",
    "scripts/checks/config/domain-terms.json",
    "packages/runner/README.md",
  ])("skips out-of-scope file %s", (path) => {
    expect(checkDomainTerms([file(path, "aws")], config)).toEqual([]);
  });

  it("scans apps sources too", () => {
    expect(checkDomainTerms([file("apps/web/src/app.tsx", "<p>AWS</p>")], config)).toHaveLength(1);
  });

  it("rejects config with uppercase or empty term lists", () => {
    expect(() => domainTermsConfigSchema.parse({ terms: ["AWS"], scan: ["**"] })).toThrow();
    expect(() => domainTermsConfigSchema.parse({ terms: [], scan: ["**"] })).toThrow();
  });
});
