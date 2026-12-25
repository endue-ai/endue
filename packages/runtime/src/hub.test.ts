import { BridgeClient, browserStub } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { PolicyHub } from "./hub";

describe("PolicyHub.readInit", () => {
  it("keeps the problem init.get reports, so the desk can say init.yaml is not in force", async () => {
    const bridge = new BridgeClient(
      browserStub({
        "init.get": () => ({ profile: "default", settings: {}, problem: "line 3 is not YAML" }),
      }),
    );
    const hub = new PolicyHub(bridge);
    await hub.readInit(bridge);
    expect(hub.initProblem).toBe("line 3 is not YAML");
    expect(hub.startProfile).toBe("default");
  });

  it("has no problem when init.get reports none", async () => {
    const bridge = new BridgeClient(
      browserStub({ "init.get": () => ({ profile: "focus", settings: {} }) }),
    );
    const hub = new PolicyHub(bridge);
    await hub.readInit(bridge);
    expect(hub.initProblem).toBeUndefined();
    expect(hub.startProfile).toBe("focus");
  });
});

describe("PolicyHub.missing", () => {
  const app = (id: string) => ({
    id,
    status: "ready" as const,
    enabled: true,
    builtIn: false,
    revision: 1,
  });
  const since = "2027-01-01T00:00:00Z";

  it("names what app.list answered as missing and the desk does not hold (ADR 0963)", () => {
    const hub = new PolicyHub(new BridgeClient(browserStub({})));
    expect(hub.missing("example.sheets")).toBe(false);
    hub.apply(
      [app("example.notes")],
      [
        { id: "example.sheets", since },
        { id: "example.notes", since },
      ],
    );
    expect(hub.missing("example.sheets")).toBe(true);
    expect(hub.missing("example.notes"), "held now").toBe(false);
    expect(hub.keeps("example.notes")).toBe(true);
    expect(hub.keeps("example.sheets")).toBe(true);
    expect(hub.keeps("example.gone")).toBe(false);
  });

  it("keeps them across a list without the answer (new titles), less what it lists", () => {
    const hub = new PolicyHub(new BridgeClient(browserStub({})));
    hub.apply([], [{ id: "example.sheets", since }]);
    hub.apply([app("example.notes")]);
    expect(hub.missing("example.sheets")).toBe(true);
    hub.apply([app("example.sheets")]);
    expect(hub.missing("example.sheets"), "back").toBe(false);
    hub.apply([], []);
    expect(hub.keeps("example.sheets"), "gone for good").toBe(false);
  });
});
