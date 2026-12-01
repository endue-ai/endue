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
});
