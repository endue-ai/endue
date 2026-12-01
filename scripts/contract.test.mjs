import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { contractStands } from "./contract.mjs";
import { evaluate } from "./scope-check.mjs";

const labelled = (name, createdAt) => ({ createdAt, label: { name } });

describe("contract", () => {
  it("stands when the body was never edited or last edited before the latest ai:ready", () => {
    const ready = labelled("ai:ready", "2026-11-20T10:00:00Z");
    assert.equal(contractStands({ lastEditedAt: null, timelineItems: { nodes: [] } }), true);
    const before = { lastEditedAt: "2026-11-20T09:59:00Z", timelineItems: { nodes: [ready] } };
    assert.equal(contractStands(before), true);
  });

  it("does not stand once the body is edited after ai:ready, until it is labelled again", () => {
    const ready = labelled("ai:ready", "2026-11-20T10:00:00Z");
    const after = { lastEditedAt: "2026-11-20T11:00:00Z", timelineItems: { nodes: [ready] } };
    assert.equal(contractStands(after), false);
    const again = labelled("ai:ready", "2026-11-20T12:00:00Z");
    assert.equal(contractStands({ ...after, timelineItems: { nodes: [ready, again] } }), true);
    const other = {
      lastEditedAt: "2026-11-20T11:00:00Z",
      timelineItems: { nodes: [labelled("bug", "2026-11-21T00:00:00Z")] },
    };
    assert.equal(contractStands(other), false);
    assert.equal(contractStands(null), false);
  });

  it("fails a pull request whose issue was edited after ai:ready", () => {
    const prBody =
      "Closes #7\n\n## As-is → To-be\n| Area | As-is | To-be | How to verify |\n|---|---|---|---|\n| a | b | c | d |\n";
    const issueBody = "### Scope\n\n- `scripts/**`\n";
    const files = ["scripts/x.mjs"];
    const fine = evaluate({ prBody, author: "", issueNumber: 7, issueBody, files });
    assert.equal(fine.ok, true, fine.problems.join("\n"));
    const edited = evaluate({
      prBody,
      author: "",
      issueNumber: 7,
      issueBody,
      files,
      standing: false,
    });
    assert.equal(edited.ok, false);
    assert.match(edited.problems.join("\n"), /edited after it was labelled ai:ready/);
  });
});
