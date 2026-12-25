// @vitest-environment jsdom

import { afterEach, expect, it, vi } from "vitest";
import type { ErisHearingHost, HearingStatus } from "../eris/hearing-model";
import { hearingSettings } from "./eris-hearing-row";

const SIZE = 190_085_487;
const initial: HearingStatus = {
  version: "f281eb45af861ab5e5297d23694b7d46e090c02c",
  ask: false,
  local: false,
  phase: "idle",
  size: SIZE,
  received: 0,
};
const host = (status: HearingStatus = initial) =>
  ({
    status: vi.fn(async () => status),
    choose: vi.fn(async (_version: string, local: boolean) => ({ ...status, local })),
    later: vi.fn(async () => status),
    retry: vi.fn(async () => ({ ...status, phase: "downloading" as const })),
    remove: vi.fn(async () => ({ ...status, local: false, phase: "idle" as const, received: 0 })),
  }) satisfies ErisHearingHost;
afterEach(() => vi.restoreAllMocks());

/** The row for `hearing` in `lang`, a button by its words, and its parts. */
function row(hearing: ErisHearingHost, lang: Parameters<typeof hearingSettings>[1] = "en") {
  const drawn = hearingSettings(hearing, lang);
  const button = (label: string) =>
    [...drawn.el.querySelectorAll("button")].find((b) => b.textContent === label);
  const shown = (label: string) => button(label)?.hidden === false;
  const amount = () => drawn.el.querySelector<HTMLElement>("[data-key=eris-hearing-amount]");
  const status = () => drawn.el.querySelector("[role=status]")?.textContent ?? "";
  return { ...drawn, button, shown, amount, status };
}

it("a model not downloaded says so, and Download is the yes that starts it", async () => {
  const hearing = host();
  hearing.choose.mockResolvedValue({
    ...initial,
    local: true,
    phase: "downloading",
    received: 45_000_000,
  });
  const r = row(hearing);
  try {
    await vi.waitFor(() => expect(r.shown("Download")).toBe(true));
    expect(r.status()).toBe("Not downloaded. Eris can't hear you on this computer until it is.");
    expect(r.el.textContent).toContain("190 MB");
    expect(r.shown("Remove")).toBe(false);
    expect(r.shown("Stop download")).toBe(false);
    r.button("Download")?.click();
    expect(hearing.choose).toHaveBeenCalledWith(initial.version, true);
    await vi.waitFor(() => expect(r.status()).toBe("Downloading the speech model."));
    expect(r.amount()?.hidden).toBe(false);
    expect(r.amount()?.textContent).toBe("45 MB of 190 MB");
    expect(r.shown("Stop download")).toBe(true);
    expect(r.shown("Download")).toBe(false);
  } finally {
    r.dispose();
  }
});

it("a download can be stopped, which takes the yes back", async () => {
  const downloading = { ...initial, local: true, phase: "downloading" as const, received: 1 };
  const hearing = host(downloading);
  hearing.choose.mockResolvedValue(initial);
  const r = row(hearing);
  try {
    await vi.waitFor(() => expect(r.shown("Stop download")).toBe(true));
    r.button("Stop download")?.click();
    expect(hearing.choose).toHaveBeenCalledWith(initial.version, false);
    await vi.waitFor(() => expect(r.shown("Download")).toBe(true));
    expect(r.amount()?.hidden).toBe(true);
  } finally {
    r.dispose();
  }
});

it("a model that is here is ready and can be removed", async () => {
  const hearing = host({ ...initial, local: true, phase: "ready", received: SIZE });
  const r = row(hearing);
  try {
    await vi.waitFor(() => expect(r.shown("Remove")).toBe(true));
    expect(r.status()).toBe("Ready. Eris hears you on this computer.");
    expect(r.shown("Download")).toBe(false);
    r.button("Remove")?.click();
    expect(hearing.remove).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(r.shown("Download")).toBe(true));
    expect(r.shown("Remove")).toBe(false);
  } finally {
    r.dispose();
  }
});

it("a failed download says so and is tried again, in the desk's language", async () => {
  const hearing = host({ ...initial, local: true, phase: "error" });
  const r = row(hearing, "ko");
  try {
    await vi.waitFor(() => expect(r.shown("다운로드 다시 시도")).toBe(true));
    expect(r.status()).toContain("다운로드하지 못했습니다");
    r.button("다운로드 다시 시도")?.click();
    expect(hearing.retry).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(r.status()).toContain("다운로드하는 중"));
  } finally {
    r.dispose();
  }
});

it("a choice the shell could not save says so and keeps the controls", async () => {
  const hearing = host();
  hearing.choose.mockRejectedValue(Error("no shell"));
  const r = row(hearing);
  try {
    await vi.waitFor(() => expect(r.shown("Download")).toBe(true));
    r.button("Download")?.click();
    await vi.waitFor(() => expect(r.status()).toBe("Could not save this choice. Try again."));
    expect(r.button("Download")?.disabled).toBe(false);
  } finally {
    r.dispose();
  }
});
