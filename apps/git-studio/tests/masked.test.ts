// What reaches the brain from a diff: secrets hidden, the rest as it is.
import { describe, expect, it } from "vitest";
import { masked } from "../ui/masked.js";

describe("masked", () => {
  it("hides keys, tokens and named secrets, and keeps the code around them", () => {
    const diff = [
      '+const API_KEY = "abcd1234efgh";',
      "+password: hunter22",
      "+aws = AKIAABCDEFGHIJKLMNOP",
      "+-----BEGIN OPENSSH PRIVATE KEY-----",
      "+b3BlbnNzaC1rZXktdjEAAAAA",
      "+-----END OPENSSH PRIVATE KEY-----",
      "+const total = items.length;",
    ].join("\n");
    const out = masked(diff);
    expect(out).toContain('API_KEY = "***');
    expect(out).toContain("password: ***");
    expect(out).toContain("aws = ***");
    expect(out).toContain("[a private key]");
    expect(out).not.toMatch(/abcd1234|hunter22|AKIAABCD|b3BlbnNz/);
    expect(out).toContain("+const total = items.length;");
  });

  it.each([
    ["Authorization: Bearer abcdef1234567890", "Authorization: Bearer ***"],
    ["authorization: Basic YWRhOmh1bnRlcjIy", "authorization: Basic ***"],
    ["curl -H 'Proxy-Authorization: abcd1234'", "curl -H 'Proxy-Authorization: ***'"],
    ["Set-Cookie: sid=abcd1234; Path=/", "Set-Cookie: ***"],
    ["sent bearer abcdefghijklmnop.qrst==, then stopped", "sent bearer ***, then stopped"],
    [
      "DATABASE_URL=postgres://app:hunter22@db:5432/shop",
      "DATABASE_URL=postgres://***@db:5432/shop",
    ],
    ["cannot reach redis://:hunter22@cache:6379", "cannot reach redis://***@cache:6379"],
    ['PGPASSWORD="four words in quotes" psql', 'PGPASSWORD="***" psql'],
    [`glpat-${"abcde".repeat(4)}`, "***"],
  ])("hides who signs in and with what: %s", (said, shown) => {
    expect(masked(said)).toBe(shown);
  });

  it.each([
    "Author: Grace Hopper <grace@example.com>",
    "listening on http://localhost:3000/a@b",
    "a basic understanding of the bearer of news",
    "비밀번호를 다시 입력하세요",
  ])("leaves what holds no secret: %s", (said) => {
    expect(masked(said)).toBe(said);
  });

  it("is not held up by a long and odd log", () => {
    const parts = [
      "password",
      "eyJ-",
      "eyJaaaaaaaa.",
      "a://b:c",
      'token = "',
      "bearer ",
      "cookie: ",
    ];
    for (const part of parts) {
      const from = performance.now();
      masked(part.repeat(4000));
      expect(performance.now() - from, part).toBeLessThan(2000);
    }
  });
});
