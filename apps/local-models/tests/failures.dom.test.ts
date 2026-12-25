// @vitest-environment jsdom
// What a failure says, where it is: the reason of a download beside its Resume, of a server whose
// models are not listed, and of an engine that did not start, also when it was kept as data.
import "./english";
import { describe, expect, it, vi } from "vitest";
import { failed, failedText, kept, Said, said, thrown } from "../ui/say.js";
import { createState, initialState } from "../ui/state.js";
import { downloadsView } from "../ui/view-downloads.js";
import { modelsView } from "../ui/view-models.js";

type State = ReturnType<typeof initialState>;
const stateOf = (over: Record<string, unknown>) =>
  createState({ ...initialState(), ...over } as unknown as State);
const download = (over: Record<string, unknown>) => ({
  id: "d1",
  kind: "file",
  name: "Qwen3-4B-Q4_K_M.gguf",
  repo: "Qwen/Qwen3-4B-GGUF",
  quant: "Q4_K_M",
  total: 1000,
  received: 400,
  state: "failed",
  startedAt: 0,
  ...over,
});

describe("a failure kept as data", () => {
  it("is the same one when it is read back", () => {
    const start = new Said("engine.error.start", {}, "Could not start llama-server: EACCES", {
      code: "io_error",
      message: "EACCES: permission denied",
    });
    const again = thrown(JSON.parse(JSON.stringify(kept(start))));
    expect(said(again)).toBe(
      "Could not start llama-server. The system does not allow it to be opened.",
    );
    expect(failed("The model did not load", again)).toMatchObject({
      title: "Could not start llama-server",
      error: { code: "io_error" },
    });
  });

  it("leaves nothing of the failure before it", () => {
    const before = kept(new Said("download.stalled", {}, "The download stalled."));
    const now = { ...before, ...kept(new Error("curl: (60) SSL certificate problem")) };
    expect(said(thrown(now))).toBe("curl: (60) SSL certificate problem");
  });

  it("is one text for a toast, and says nothing twice", () => {
    const stalled = new Said("download.stalled", {}, "The download stalled.");
    expect(failedText("a.gguf was not downloaded", stalled)).toBe(
      "a.gguf was not downloaded. The download stalled.",
    );
    const not = new Said("engine.error.notLoaded", {}, "The model did not load.");
    expect(failedText(said(not), not)).toBe("The model did not load.");
  });
});

describe("a failure in its row", () => {
  it("a download says why it stopped, in our words or by the server's status", () => {
    const S = stateOf({
      downloads: [
        download(kept(new Said("download.dropped", {}, "The connection dropped"))),
        download({
          id: "d2",
          ...kept(Object.assign(new Error("curl: (22) error: 404"), { status: 404 })),
        }),
        download({ id: "d3", state: "running" }),
      ],
    });
    const { el } = downloadsView({ S, local: { downloads: {} } } as never);
    const rows = [...el.querySelectorAll<HTMLElement>(".lm-download")];
    const title = (row?: HTMLElement) => row?.querySelector(".desk-error-title")?.textContent;
    expect(title(rows[0])).toBe("The connection dropped; resume to go on.");
    expect(title(rows[1])).toContain("The download failed. It is not there.");
    expect(rows[1]?.querySelector("pre")?.textContent).toContain("error: 404");
    expect(title(rows[2])).toBeUndefined();
    expect(rows[2]?.querySelector(".lm-download-words")?.textContent).toContain("400 B of 1.0 KB");
  });

  it("a server that did not list its models says so, and Try again looks again", () => {
    const scan = vi.fn();
    const server = {
      id: "127.0.0.1:11434",
      kind: "ollama",
      host: "127.0.0.1",
      port: 11434,
      label: "Ollama",
      status: "online",
      error: Object.assign(new Error("no answer"), { code: "timeout" }),
    };
    const app = { S: stateOf({ servers: [server] }), scan, store: {}, local: {} };
    const { el } = modelsView(app as never);
    const panel = el.querySelector<HTMLElement>(".lm-server-card .desk-error-panel");
    expect(panel?.querySelector(".desk-error-title")?.textContent).toBe(
      "The models of this server could not be listed. It did not answer in time. Try again in a moment.",
    );
    panel?.querySelector<HTMLButtonElement>(".desk-error-actions button")?.click();
    expect(scan).toHaveBeenCalledOnce();
  });
});
