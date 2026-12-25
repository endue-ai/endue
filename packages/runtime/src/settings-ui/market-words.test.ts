// @vitest-environment jsdom
// What an install or going back that failed says (ADR 0932): its own words for what a market sent,
// whatever the code, and the kind's words for the rest. The core's own text stays the panel's error.
import { BridgeCallError } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { failureLine } from "../failure";
import { notBack, notInstalled } from "./market-words";

const failed = (code: string, message = "The bundle is gone.") =>
  new BridgeCallError("app.install", { code: code as never, message });
const line = (panel: Parameters<typeof failureLine>[0]) =>
  failureLine(panel).querySelector(".desk-error-title")?.textContent;

describe("an install that failed", () => {
  it.each([
    [
      "invalid_params",
      "Clock was not installed. What arrived is not what the market lists, or it changed since you reviewed it. Review it again, then install.",
    ],
    [
      "permission_denied",
      "Clock was not installed. What arrived is not what the market lists, or it changed since you reviewed it. Review it again, then install.",
    ],
    [
      "already_exists",
      "Clock was not installed. The desk already has another version of it. Remove that one first, then install.",
    ],
    ["timeout", "Clock was not installed. It did not answer in time. Try again in a moment."],
  ])("%s says why and what to do", (code, words) => {
    expect(line(notInstalled(failed(code), "Clock", "en"))).toBe(words);
  });

  it("a download that broke off says the connection's words, never a file's", () => {
    const words = line(notInstalled(failed("io_error"), "시계", "ko"));
    expect(words).toMatch(/^시계 설치를 마치지 못했습니다\. .*연결/u);
    expect(words).not.toMatch(/파일|폴더/u);
  });
});

describe("going back that failed", () => {
  it.each(["not_found", "invalid_params", "permission_denied"])(
    "%s: that version is no longer to be had",
    (code) => {
      expect(line(notBack(failed(code), "en"))).toBe(
        "The earlier version did not come back. That version can no longer be used.",
      );
    },
  );

  it("says the kind's words for anything else", () => {
    expect(line(notBack(failed("timeout"), "en"))).toMatch(
      /^The earlier version did not come back\. It did not answer in time\./,
    );
  });
});
