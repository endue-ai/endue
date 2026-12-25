import type { AppInfo, BridgeClient, BrowserStub, Item, ItemSource } from "@endue-ai/bridge";
import type { BrowserBridge, Envelope } from "../../src/bridge/browser";
import type { StubFolder } from "../../src/bridge/folder";
import type { ManualClock, RemotePages, Runtime } from "../../src/index";
import type { Desk } from "../../src/shell/Desk";
import type { FixtureWm } from "./wm";

declare global {
  interface Window {
    /** Test handle installed by the fixture pages only. */
    __desk: {
      clock: ManualClock;
      runtime: Runtime;
      stub: BrowserStub;
      commands: string[];
      client?: BridgeClient;
    };
    /** The terminal fixture (terminal.html): what its PTY was written, and printing more to it. */
    __terminal: {
      writes: Array<{ data: string; encoding: string }>;
      print(text: string): void;
      /** What a plain modern terminal draws (terminal-pattern.ts). */
      pattern: string;
    };
    /** The onboarding fixture's in-memory store.get/store.set backing. */
    __deskStore: Record<string, unknown>;
    /** The onboarding fixture's open microphone question (?mic=ask): the person's answer to it. */
    __deskMic?: (granted: boolean) => void;
    /** What the first run asked of "Start as suggested" (onboarding.ts, ?setup), in order. */
    __deskSetup?: [string, unknown][];
    /** The shell fixture's handle (shell.html). */
    __shell: {
      desk: Desk;
      /** What the window manager (desk-wm, absent here) would publish, taken by the runtime. */
      wm: FixtureWm;
      clock: ManualClock;
      bridge: BrowserBridge;
      /** The core's stub, to emit app.changed and the like. */
      stub: BrowserStub;
      /** The files on the fixture's disk (?files=1), by path, as data URLs (file-viewers.ts). */
      files: Record<string, string>;
      step(ms: number): void;
      envelopes: { user: Envelope; eris: Envelope };
      /** The wake engine (?hey=1). */
      hey?: import("./hey").HeyFake;
      /** The core's work in a folder (?work=1). */
      work?: import("../../src/work/testing").WorkFake;
      /** The core's app builds (?build=1). */
      build?: import("./build").BuildFake;
      /** A friend and a list to use with them (?together=1). */
      together?: import("./together").TogetherFake;
    };
    /** The system surface fixture (system.html): the messages it carried, and the runtime's pages. */
    __system: {
      posted: Array<{ host: string; type: unknown; to: "page" | "desk" }>;
      pages: RemotePages;
    };
    /** The desk fixture's desk folder (~/.desk) in memory: saved profiles, keys.yaml. */
    __deskFolder: StubFolder;
    /** The desk fixture's fs.write calls, in order. */
    __deskWritten: Array<{ path: string; content: string }>;
    /** The edges fixture's app.list, to change before emitting app.changed. */
    __deskApps: AppInfo[];
    /** The views fixture (views.html): its views saved, the test callers' runs, the index changed. */
    __views: {
      ready: Promise<void>;
      /** The paths fs.read served the fixture files from, in order (fixture/universal-files.ts). */
      reads: string[];
      invoked: Array<{ id: string; args: unknown; caller: string }>;
      /** What test.search's commands (test.search.find, test.search.record) were run with. */
      search: Array<{ id: string; args: unknown; caller: string }>;
      upsert(item: Item): void;
      remove(source: ItemSource, id: string): boolean;
    };
  }
}
