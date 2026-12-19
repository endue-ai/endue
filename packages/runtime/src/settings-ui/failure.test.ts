// A failed call in Settings speaks the person's language (docs/qa/TESTING.md, "Odd cases"): the
// core writes English, so a Korean desk shows the catalog's sentence and keeps the core's words in
// the title; an English desk shows the core's words without the bridge's method and code.
// @vitest-environment jsdom
import { BridgeCallError } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { failureDetail, failureText, showFailure } from "./failure";

const refused = new BridgeCallError("settings.set", {
  code: "invalid_params",
  message: "brain.work must be one of the brains listed",
});

describe("a failure in Settings", () => {
  it("is the catalog's sentence in Korean, never the core's English", () => {
    const { text, detail } = failureText("ko", refused);
    expect(text).toBe("쓸 수 없는 값입니다.");
    expect(text).not.toMatch(/[A-Za-z]/);
    expect(detail).toBe("brain.work must be one of the brains listed");
  });

  it("is the core's own words in English, without the method and code before them", () => {
    expect(failureText("en", refused).text).toBe("brain.work must be one of the brains listed");
    expect(failureDetail(refused)).not.toContain("settings.set");
  });

  it("has a sentence for every code in every language, and a general one for the rest", () => {
    const codes = [
      "permission_denied",
      "invalid_params",
      "not_found",
      "already_exists",
      "io_error",
      "timeout",
      "cancelled",
      "unsupported",
      "invalid_value",
      "internal",
      "signed_out",
      "offline",
      "forbidden",
    ] as const;
    for (const lang of ["ko", "ja", "zh", "fr", "de"] as const)
      for (const code of codes) {
        const error = new BridgeCallError("connector.connect", { code, message: "x" });
        const { text } = failureText(lang, error);
        expect(text, `${lang} ${code}`).not.toMatch(/^settingsUi\.|failure\./);
        expect(text, `${lang} ${code}`).not.toBe("x");
      }
    // A code the catalog does not know yet, a plain Error, a string thrown: the general sentence.
    const unknown = Object.assign(new Error("boom"), { code: "brand_new" });
    expect(failureText("ko", unknown).text).toBe("완료하지 못했습니다.");
    expect(failureText("ko", new Error("boom")).text).toBe("완료하지 못했습니다.");
    expect(failureText("ko", "boom")).toEqual({ text: "완료하지 못했습니다.", detail: "boom" });
  });

  it("puts the core's words in the alert's title only when they are not what it shows", () => {
    const alert = document.createElement("p");
    showFailure(alert, "ko", refused);
    expect(alert.textContent).toBe("쓸 수 없는 값입니다.");
    expect(alert.title).toBe("brain.work must be one of the brains listed");
    showFailure(alert, "en", refused);
    expect(alert.textContent).toBe("brain.work must be one of the brains listed");
    expect(alert.hasAttribute("title")).toBe(false);
  });
});
