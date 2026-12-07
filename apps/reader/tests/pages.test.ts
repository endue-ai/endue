// @vitest-environment jsdom
// Long books: what is drawn near the screen, and what is given back once it is far from it.
import { afterEach, expect, it, vi } from "vitest";
import { openPdf } from "../ui/formats/pdf.js";
import { createPages } from "../ui/pages.js";
import { paintPdf } from "../ui/pdf-paint.js";
import { createView } from "../ui/view.js";
import { loadPage } from "./harness";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

type Paint = (i: number, host: HTMLElement, hooks: { left?: AbortSignal }) => Promise<void>;

function long(paint: Paint) {
  const book = {
    kind: "pages" as const,
    format: "PDF",
    title: "Long",
    pages: Array.from({ length: 40 }, () => ({ width: 100, height: 200 })),
    toc: [],
    text: async () => "",
    release: vi.fn(),
    paint: vi.fn((i: number, host: HTMLElement, _zoom: number, hooks: { left?: AbortSignal }) =>
      paint(i, host, hooks),
    ),
  };
  const host = document.createElement("div");
  const scroller = document.createElement("div");
  scroller.append(host);
  const view = createPages(document, host, scroller, { moved() {}, go() {}, external() {} });
  view.load(book, { at: { unit: 0, offset: 0 }, zoom: 1 });
  const box = (i: number) => host.children[i] as HTMLElement;
  return { book, view, scroller, box };
}

it("a page far from the screen gives back its canvas and what drawing it decoded", async () => {
  const { book, view, box } = long(async (_i, host) => {
    host.replaceChildren(document.createElement("canvas"));
  });
  await view.drawn(0);
  const canvas = box(0).querySelector("canvas");
  expect(canvas?.width).toBe(300);
  await view.drawn(20);
  view.goTo(20);
  expect(book.release.mock.calls.map(([i]) => i)).toEqual(expect.arrayContaining([0, 1]));
  expect(box(0).childElementCount).toBe(0);
  expect(canvas?.width).toBe(0);
  expect(box(20).querySelector("canvas")?.width).toBe(300);
});

it("a page that leaves the screen while it is drawn stops, and stays empty", async () => {
  const left: number[] = [];
  let finish = () => {};
  const { book, view, box } = long(async (i, host, hooks) => {
    if (i !== 0) return;
    hooks.left?.addEventListener("abort", () => left.push(i));
    await new Promise<void>((resolve) => {
      finish = resolve;
    });
    host.replaceChildren(document.createElement("canvas"));
  });
  const first = view.drawn(0);
  await vi.waitFor(() => expect(book.paint).toHaveBeenCalled());
  view.goTo(20);
  expect(left).toEqual([0]);
  finish();
  await first;
  expect(box(0).childElementCount).toBe(0);
  expect(box(0).dataset.drawn).toBeUndefined();
});

it("a long scroll draws the pages it passes before it ends", async () => {
  vi.useFakeTimers();
  const { book, scroller } = long(async () => {});
  await vi.runAllTimersAsync();
  book.paint.mockClear();
  for (let i = 1; i <= 10; i++) {
    scroller.scrollTop = i * 200;
    scroller.dispatchEvent(new Event("scroll"));
    await vi.advanceTimersByTimeAsync(30);
  }
  expect(book.paint.mock.calls.length).toBeGreaterThan(5);
});

it("leaving a PDF page cancels its drawing alone, and the page can be released", async () => {
  const cancel = vi.fn();
  const cleanup = vi.fn();
  const destroy = vi.fn(async () => {});
  let rendering = () => {};
  const begun = new Promise<void>((resolve) => {
    rendering = resolve;
  });
  const pdfjs = {
    getDocument: () => ({
      destroy,
      promise: Promise.resolve({
        numPages: 2,
        getPage: async () => ({
          cleanup,
          getViewport: () => ({ width: 100, height: 200, scale: 1 }),
          render: () => {
            rendering();
            return {
              cancel,
              promise: new Promise((_, reject) => cancel.mockImplementation(() => reject("left"))),
            };
          },
        }),
        getOutline: async () => [],
        getMetadata: async () => ({}),
      }),
    }),
  };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    {} as CanvasRenderingContext2D,
  );
  const book = await openPdf(new Uint8Array(), { pdfjs });
  const left = new AbortController();
  const host = document.createElement("div");
  const hooks = { go() {}, external() {}, left: left.signal };
  const painting = paintPdf(pdfjs, book, 0, host, 1, hooks).catch((error: unknown) => error);
  await begun;
  left.abort();
  expect(await painting).toBe("left");
  expect(cancel).toHaveBeenCalledOnce();
  expect(book.stopped()).toBe(false);
  expect(destroy).not.toHaveBeenCalled();
  book.release(0);
  await vi.waitFor(() => expect(cleanup).toHaveBeenCalledOnce());
});

it("a PDF opens before its contents are read, and shows them once they are", async () => {
  let answer = () => {};
  const getDestination = vi.fn(
    (_name: string) =>
      new Promise<[number]>((resolve) => {
        answer = () => resolve([1]);
      }),
  );
  const pdfjs = {
    getDocument: () => ({
      destroy: async () => {},
      promise: Promise.resolve({
        numPages: 2,
        getPage: async () => ({ getViewport: () => ({ width: 100, height: 200 }) }),
        getOutline: async () => [{ title: "Part two", dest: "two" }],
        getDestination,
        getMetadata: async () => ({}),
      }),
    }),
  };
  const book = { ...(await openPdf(new Uint8Array(), { pdfjs })), paint: async () => {} };
  expect(getDestination).not.toHaveBeenCalled();

  loadPage(document);
  const none = () => {};
  const actions = { moved: none, zoomed: none, bookmark: none, note: none, forget: none };
  const view = createView(document, { ...actions, unlock: none });
  const place = { at: { unit: 0, offset: 0 }, zoom: 1, bookmarks: [], notes: [] };
  view.show({ buffer: "b", path: "~/a.pdf", name: "a.pdf", size: 1, book, ...place });
  const contents = document.getElementById("contents");
  await vi.waitFor(() => expect(getDestination).toHaveBeenCalledOnce());
  expect(contents?.textContent).toBe("");
  answer();
  await vi.waitFor(() => expect(contents?.querySelector("button")?.textContent).toBe("Part two"));
  view.show(null);
});
