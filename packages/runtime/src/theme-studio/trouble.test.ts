// @vitest-environment jsdom
import { BridgeCallError, type ErrorCode } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { trouble, unlisted, unreadMarkets } from "./trouble";

const title = "tide.desk-theme was not imported.";
const wrong = "It is not a theme of the desk.";
const refused = (code: ErrorCode, message: string) =>
  new BridgeCallError("theme.import", { code, message });

describe("what the studios say of a thing that did not go through", () => {
  it("a file that is not one of ours is said to be so, and what was thrown stays in the details", () => {
    const broken = new SyntaxError("Unexpected token } in JSON at position 4");
    expect(trouble(title, broken, wrong)).toEqual({ title, error: broken, cause: wrong });
    const unfit = refused("invalid_params", "manifest.kind: expected theme");
    expect(trouble(title, unfit, wrong)).toEqual({ title, error: unfit, cause: wrong });
  });

  it("a reason that is not the file's is the system's own", () => {
    const full = refused("io_error", "No space left on device (os error 28)");
    expect(trouble(title, full, wrong)).toEqual({ title, error: full });
    // Without words for a bad file there is nothing more to say of one.
    const unfit = refused("invalid_params", "name: too long");
    expect(trouble(title, unfit)).toEqual({ title, error: unfit });
  });

  it("what the person stopped themselves says nothing", () => {
    expect(trouble(title, refused("cancelled", "the dialog was closed"), wrong)).toBeNull();
  });

  it("a market that sends another thing than it lists is refused as the core refuses it", () => {
    expect(unlisted("market.fern is a design system")).toMatchObject({
      message: "market.fern is a design system",
      code: "invalid_params",
    });
  });

  it("each market that could not be read is a line of its own, by its host", () => {
    const lines = unreadMarkets(
      [
        {
          market: "https://one.test/index.json",
          message: "https://one.test/index.json answered 503",
        },
        { market: "https://둘.test/a/b/c.json", message: "index.json: themes[2] has no name" },
      ],
      (market) => `${market} could not be read.`,
    );
    expect(lines.map((line) => line.querySelector(".desk-error-title")?.textContent)).toEqual([
      expect.stringMatching(/^one\.test could not be read\. /),
      expect.stringMatching(/could not be read\. /),
    ]);
    expect(lines.map((line) => line.dataset.tone)).toEqual(["warning", "warning"]);
    expect(lines[0]?.querySelector("details pre")?.textContent).toContain("answered 503");
    expect(unreadMarkets([], (market) => market)).toEqual([]);
  });
});
