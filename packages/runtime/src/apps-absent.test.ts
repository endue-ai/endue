import { describe, expect, it } from "vitest";
import { notInstalled } from "./apps-absent";
import { CommandError } from "./commands";

describe("an app the desk does not hold", () => {
  it("words an app that is not installed", () => {
    const error = notInstalled("endue.docker");
    expect(error).toBeInstanceOf(CommandError);
    expect(error.code).toBe("failed");
    expect(error.message).toBe("endue.docker is not installed");
  });
});
