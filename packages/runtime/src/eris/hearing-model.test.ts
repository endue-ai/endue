// @vitest-environment jsdom

import { LANGUAGES, type Language } from "@endue-ai/bridge";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { erisText } from "./copy";
import { askHearing, type ErisHearingHost, type HearingStatus } from "./hearing-model";

beforeAll(() => {
  const proto = HTMLDialogElement.prototype;
  if (typeof proto.showModal === "function") return;
  Object.assign(proto, {
    showModal(this: HTMLDialogElement) {
      this.open = true;
    },
    close(this: HTMLDialogElement) {
      this.open = false;
    },
  });
  return () => {
    Reflect.deleteProperty(proto, "showModal");
    Reflect.deleteProperty(proto, "close");
  };
});

const SIZE = 190_085_487;
const initial: HearingStatus = {
  version: "f281eb45af861ab5e5297d23694b7d46e090c02c",
  ask: true,
  local: false,
  phase: "idle",
  size: SIZE,
  received: 0,
};
const host = (status: HearingStatus = initial) =>
  ({
    status: vi.fn(async () => status),
    choose: vi.fn(async (_version: string, local: boolean) => ({ ...status, ask: false, local })),
    later: vi.fn(async () => ({ ...status, ask: false })),
    retry: vi.fn(async () => ({ ...status, phase: "downloading" as const })),
    remove: vi.fn(async () => ({ ...status, ask: false, local: false })),
  }) satisfies ErisHearingHost;
afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

/** The open question, a button by its words, and what it says. */
async function question(hearing: ErisHearingHost, lang: Language = "en") {
  const gone = new AbortController();
  const closed = askHearing(hearing, document.body, lang, gone.signal, 5);
  await vi.waitFor(() => expect(document.querySelector("dialog[open]")).toBeTruthy());
  const dialog = document.querySelector("dialog") as HTMLDialogElement;
  const button = (label: string) =>
    [...dialog.querySelectorAll("button")].find((b) => b.textContent === label);
  const press = (label: string) => {
    const found = button(label);
    if (!found) throw Error(`no ${label} in ${dialog.textContent}`);
    found.click();
  };
  return { dialog, gone, closed, button, press };
}

it("says what is downloaded, how large, from where and that audio stays here, in six languages", async () => {
  for (const lang of LANGUAGES) {
    const hearing = host();
    const { dialog, press, closed } = await question(hearing, lang);
    const size = new Intl.NumberFormat(lang, {
      style: "unit",
      unit: "megabyte",
      maximumFractionDigits: 0,
    }).format(SIZE / 1e6);
    const explain = erisText(lang, "hearing.explain", { size });
    expect(dialog.textContent, lang).toContain(explain);
    expect(explain, lang).toContain("Hugging Face");
    expect(explain, lang).toMatch(/190/u);
    if (lang !== "en") expect(explain, lang).not.toBe(erisText("en", "hearing.explain", { size }));
    expect(hearing.choose).not.toHaveBeenCalled();
    press(erisText(lang, "hearing.no"));
    await closed;
  }
  expect(erisText("en", "hearing.explain", { size: "190 MB" })).toMatch(/stays on this computer/u);
});

it("a yes downloads the version it showed, shows how much has come, and closes once it is here", async () => {
  const hearing = host();
  const downloading = { ...initial, ask: false, local: true, phase: "downloading" as const };
  hearing.choose.mockResolvedValue({ ...downloading, received: 45_000_000 });
  hearing.status.mockResolvedValueOnce(initial);
  hearing.status.mockResolvedValue({ ...downloading, received: 45_000_000 });
  const { dialog, press, closed, button } = await question(hearing);
  const bar = dialog.querySelector("progress");
  expect(bar?.hidden).toBe(true);
  press("Download");
  expect(hearing.choose).toHaveBeenCalledWith(initial.version, true);
  await vi.waitFor(() => expect(dialog.textContent).toContain("45 MB of 190 MB"));
  const hide = button("Hide");
  expect(document.activeElement, "the button in the place of the one pressed").toBe(hide);
  hearing.status.mockResolvedValue({ ...downloading, received: 95_000_000 });
  await vi.waitFor(() => expect(dialog.textContent).toContain("95 MB of 190 MB"));
  expect(dialog.textContent).toContain("Downloading the speech model.");
  expect([bar?.hidden, bar?.value, bar?.max]).toEqual([false, 95_000_000, SIZE]);
  expect(button("Hide"), "more bytes draw no new button").toBe(hide);
  expect(dialog.open).toBe(true);
  hearing.status.mockResolvedValue({ ...downloading, phase: "ready", received: SIZE });
  await closed;
  expect(document.querySelector("dialog")).toBeNull();
  expect(hearing.later).not.toHaveBeenCalled();
});

it("hiding a download leaves it running and lets the turn go on", async () => {
  const hearing = host();
  const downloading = { ...initial, ask: false, local: true, phase: "downloading" as const };
  hearing.choose.mockResolvedValue(downloading);
  const { press, closed, button } = await question(hearing);
  hearing.status.mockResolvedValue(downloading);
  press("Download");
  await vi.waitFor(() => expect(button("Hide")).toBeTruthy());
  press("Hide");
  await closed;
  expect(document.querySelector("dialog")).toBeNull();
  expect(hearing.choose).toHaveBeenCalledTimes(1);
  expect(hearing.remove).not.toHaveBeenCalled();
});

it("a failed download says so and can be tried again", async () => {
  const hearing = host();
  const failed = { ...initial, ask: false, local: true, phase: "error" as const };
  hearing.choose.mockResolvedValue(failed);
  const { dialog, press, closed, button } = await question(hearing);
  hearing.status.mockResolvedValue(failed);
  press("Download");
  await vi.waitFor(() => expect(button("Retry download")).toBeTruthy());
  expect(dialog.textContent).toContain(erisText("en", "hearing.error"));
  hearing.status.mockResolvedValue({ ...failed, phase: "ready", received: SIZE });
  press("Retry download");
  expect(hearing.retry).toHaveBeenCalledOnce();
  await closed;
});

it("no is kept: the version is answered and the question does not come back", async () => {
  const hearing = host();
  const { press, closed } = await question(hearing, "ko");
  press("다운로드하지 않기");
  await closed;
  expect(hearing.choose).toHaveBeenCalledWith(initial.version, false);
  expect(hearing.later).not.toHaveBeenCalled();
  hearing.status.mockResolvedValue({ ...initial, ask: false });
  await askHearing(hearing, document.body, "ko", new AbortController().signal);
  expect(document.querySelector("dialog")).toBeNull();
});

it("closing the question saves nothing: it comes back in the next run", async () => {
  const hearing = host();
  const { dialog, closed } = await question(hearing);
  dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
  await closed;
  expect(hearing.later).toHaveBeenCalledOnce();
  expect(hearing.choose).not.toHaveBeenCalled();
});

it("asks nothing when the host does not ask or cannot answer, one at a time, and none once the turn is gone", async () => {
  const hearing = host();
  const first = await question(hearing);
  await askHearing(hearing, document.body, "en", first.gone.signal);
  expect(document.querySelectorAll("dialog")).toHaveLength(1);
  first.gone.abort();
  await first.closed;
  expect(document.querySelector("dialog")).toBeNull();
  expect(hearing.choose).not.toHaveBeenCalled();
  expect(hearing.later).not.toHaveBeenCalled();
  const gone = new AbortController();
  gone.abort();
  await askHearing(hearing, document.body, "en", gone.signal);
  hearing.status.mockRejectedValue(Error("no shell"));
  await askHearing(hearing, document.body, "en", new AbortController().signal);
  hearing.status.mockResolvedValue({ ...initial, ask: false });
  await askHearing(hearing, document.body, "en", new AbortController().signal);
  await askHearing(undefined, document.body, "en", new AbortController().signal);
  expect(document.querySelector("dialog")).toBeNull();
});
