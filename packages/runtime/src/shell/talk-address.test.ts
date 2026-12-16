// Who the next line goes to (ADR 0460): Eris, or the agent chosen while it floats; never a window.
import type { LocalAgent } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import type { SurfacePlacement } from "../modes/types";
import type { DeskState } from "./state";
import { emptyState } from "./state";
import { addressOfView, canTake, currentAddress, cycleOf, nextTalkTo } from "./talk-address";

const win = (id: string): SurfacePlacement =>
  ({ id, app: id, x: 0, y: 0, w: 400, h: 300, pinned: false }) as SurfacePlacement;

const claude = { id: "claude", name: "Claude Code" } as LocalAgent;
const codex = { id: "codex", name: "Codex" } as LocalAgent;

function desk(over: Partial<DeskState> = {}) {
  const s = emptyState("en");
  return {
    ...s,
    localAgents: [claude, codex],
    agents: [{ id: "ag_1", name: "Miso", status: "active" }],
    ...over,
    wm: { ...s.wm, windows: { "1": [win("notes"), win("local:claude")] } },
  } as unknown as DeskState;
}

describe("the talk line's address", () => {
  it("the_line_goes_to_eris_whatever_window_is_in_use", () => {
    expect(currentAddress(desk())).toEqual({ kind: "eris" });
    expect(currentAddress(desk({ focused: "notes" }))).toEqual({ kind: "eris" });
    // Even an agent's own window in use leaves the line with Eris until the agent is chosen.
    expect(currentAddress(desk({ focused: "local:claude" }))).toEqual({ kind: "eris" });
  });

  it("the_line_goes_to_the_agent_chosen_while_its_profile_floats", () => {
    const chosen = desk({ talkTo: "local:claude", floats: [{ view: "local:claude" }] });
    expect(currentAddress(chosen)).toEqual({
      kind: "agent",
      agent: "claude",
      local: true,
      view: "local:claude",
    });
    // Its profile put away, or the agent no longer listed: Eris again.
    expect(currentAddress(desk({ talkTo: "local:claude", floats: [] }))).toEqual({ kind: "eris" });
    expect(
      currentAddress(
        desk({ talkTo: "local:claude", floats: [{ view: "local:claude" }], localAgents: [] }),
      ),
    ).toEqual({ kind: "eris" });
  });

  it("an_agents_view_names_it_and_any_other_view_is_eris", () => {
    expect(addressOfView("agent:ag_1")).toEqual({
      kind: "agent",
      agent: "ag_1",
      local: false,
      view: "agent:ag_1",
    });
    expect(addressOfView("endue-agent:ag_2")).toMatchObject({ agent: "ag_2", local: false });
    expect(addressOfView("notes")).toEqual({ kind: "eris" });
    expect(addressOfView(null)).toEqual({ kind: "eris" });
  });

  it("alt_up_goes_through_eris_and_the_floating_agents_that_take_a_line_in_order", () => {
    const floats = [
      { view: "local:claude" },
      { view: "agent:ag_1" },
      { view: "local:gone" },
      { view: "local:codex" },
    ];
    const s = desk({ floats });
    // An agent of the directory floats, but the line cannot go to it (ADR 0729).
    expect(cycleOf(s).map((a) => (a.kind === "agent" ? a.view : "eris"))).toEqual([
      "eris",
      "local:claude",
      "local:codex",
    ]);
    expect(nextTalkTo(s)).toBe("local:claude");
    expect(nextTalkTo({ ...s, talkTo: "local:claude" })).toBe("local:codex");
    expect(nextTalkTo({ ...s, talkTo: "local:codex" })).toBeNull();
  });

  it("only_an_agent_that_can_take_a_line_is_an_address", () => {
    expect(canTake({ kind: "local", id: "claude", view: "local:claude" })).toBe(true);
    expect(canTake({ kind: "directory", id: "ag_1", view: "agent:ag_1" })).toBe(false);
    // An endue agent takes it into its latest conversation (ADR 0775).
    expect(canTake({ kind: "endue", id: "a1", view: "endue-agent:a1" })).toBe(true);
    // Chosen and floating, one that cannot gives Eris.
    const s = desk({ talkTo: "agent:ag_1", floats: [{ view: "agent:ag_1" }] });
    expect(currentAddress(s)).toEqual({ kind: "eris" });
  });
});
