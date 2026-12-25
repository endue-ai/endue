// Turning Wi-Fi off while Eris's brain answers over the network (ADR 0471): the card says she stops
// answering, in the person's language; any other card keeps the core's preview as it is.
import { describe, expect, it } from "vitest";
import type { PermApprovalData } from "../../../packages/bridge/src/index";
import { approvalModel } from "../ui/approval.js";
import { sayIn } from "./say";

const wifiOff: PermApprovalData = {
  approvalId: "a-1",
  caller: "agent:eris",
  action: "system.act",
  permission: { permission: "system:control", groups: ["radios"] },
  target: "wifi-off",
  preview: { kind: "input", text: "Eris answers over the network." },
};

describe("the Wi-Fi-off card", () => {
  it("says Eris stops answering, in the person's language", () => {
    const en = approvalModel(wifiOff, [], 0, sayIn("en"));
    expect(en.preview?.lines.map((l) => l.text)).toEqual([
      "Eris answers over the network: with Wi-Fi off she stops answering until it is back.",
    ]);
    const ko = approvalModel(wifiOff, [], 0, sayIn("ko"));
    expect(ko.preview?.lines[0]?.text).toContain("Wi-Fi를 끄면");
  });

  it("a local brain's card has no such line", () => {
    const local = approvalModel({ ...wifiOff, preview: undefined }, [], 0, sayIn("en"));
    expect(local.preview).toBeNull();
    const on = approvalModel({ ...wifiOff, target: "wifi-on" }, [], 0, sayIn("en"));
    expect(on.preview?.lines[0]?.text).toBe("Eris answers over the network.");
  });
});
