import { describe, expect, it } from "vitest";
import {
  devicesFor,
  forNewChat,
  lineConditions,
  plainConditions,
  shortModel,
  summary,
} from "./conditions";

const MODELS = ["anthropic/claude-sonnet-4.5", "openai/gpt-5.1"];

describe("a request's conditions (ADR 0730)", () => {
  it("names only what is not the default, in endue.ai's words", () => {
    expect(summary("en", plainConditions())).toBe("");
    expect(summary("en", { environment: "chrome", format: "presentation", approval: "ask" })).toBe(
      "Chrome · Slides · Ask every time",
    );
    expect(
      summary("ko", { environment: "workspace", format: "spreadsheet", approval: "allowAll" }),
    ).toBe("엑셀 · 모든 권한 허용");
  });

  it("a line carries what was chosen, and a new chat its level", () => {
    expect(lineConditions(plainConditions(), MODELS, true)).toEqual({});
    expect(
      lineConditions(
        {
          model: "openai/gpt-5.1",
          environment: "chrome",
          deviceId: "res_1",
          format: "pdf",
          approval: "ask",
        },
        MODELS,
        true,
      ),
    ).toEqual({
      model: "openai/gpt-5.1",
      environment: "chrome",
      deviceId: "res_1",
      outputFormat: "pdf",
      approvalLevel: "ask",
    });
    // A model the agent no longer has is not sent; an existing conversation keeps its own level.
    expect(
      lineConditions({ model: "x/gone", environment: "workspace", approval: "ask" }, MODELS, false),
    ).toEqual({});
  });

  it("Allow all never carries over to a new chat", () => {
    expect(forNewChat({ environment: "chrome", approval: "allowAll" })).toEqual({
      environment: "chrome",
      approval: "auto",
    });
    expect(forNewChat({ environment: "workspace", approval: "ask" }).approval).toBe("ask");
  });

  it("lists the devices of the environment's kind, and shortens a model's name", () => {
    const devices = [
      { id: "res_1", kind: "computer" as const, name: "Laptop", workspace: false },
      { id: "res_2", kind: "chrome" as const, name: "Chrome", workspace: false },
    ];
    expect(devicesFor(devices, "chrome").map((d) => d.id)).toEqual(["res_2"]);
    expect(devicesFor(devices, "workspace").map((d) => d.id)).toEqual(["res_1"]);
    expect(shortModel("anthropic/claude-sonnet-4.5")).toBe("claude-sonnet-4.5");
  });
});
