import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { readList } from "./release-apps.mjs";
import { checkReach, guardRelease, leftOut, readable, stopMessage } from "./release-reach.mjs";

const REPO = "endue-ai/endue";
const LIST = [
  { id: "endue.notes", installer: true },
  { id: "endue.weather", installer: false },
  { id: "endue.atlas", installer: false },
];
const event = (isPrivate, fullName = REPO) => ({
  repository: { full_name: fullName, private: isPrivate },
});
/** A request that answers `status` and counts its calls. */
const answering = (status) => {
  const request = async (url) => {
    request.urls.push(url);
    return status;
  };
  request.urls = [];
  return request;
};
const eventFile = (value) => {
  const dir = mkdtempSync(join(tmpdir(), "release-reach-"));
  const path = join(dir, "event.json");
  writeFileSync(path, JSON.stringify(value));
  return path;
};
const actions = (isPrivate) => ({
  GITHUB_ACTIONS: "true",
  GITHUB_REPOSITORY: REPO,
  GITHUB_EVENT_PATH: eventFile(event(isPrivate)),
});

describe("release-reach", () => {
  it("names the apps a list leaves out of the installer", () => {
    assert.deepEqual(leftOut(LIST), ["endue.weather", "endue.atlas"]);
    assert.deepEqual(leftOut([{ id: "endue.notes", installer: true }]), []);
    // This repository's list: the raw file the guard reads leaves out what release-apps.mjs does.
    const raw = JSON.parse(readFileSync(new URL("./release-apps.json", import.meta.url), "utf8"));
    assert.deepEqual(leftOut(raw.apps), leftOut(readList()));
    assert.ok(leftOut(readList()).length > 0);
  });

  it("reads from the run's own event whether the repository is private", async () => {
    const request = answering(200);
    assert.equal(await readable(REPO, { event: event(true), request }), false);
    assert.equal(await readable(REPO, { event: event(false), request }), true);
    assert.equal(await readable("Endue-AI/Endue", { event: event(true), request }), false);
    assert.deepEqual(request.urls, []);
  });

  it("asks GitHub without credentials when the event says nothing of this repository", async () => {
    const found = answering(200);
    assert.equal(
      await readable(REPO, { event: event(true, "someone/else"), request: found }),
      true,
    );
    assert.deepEqual(found.urls, ["https://github.com/endue-ai/endue"]);
    assert.equal(await readable(REPO, { request: answering(301) }), true);
    assert.equal(await readable(REPO, { event: {}, request: answering(404) }), false);
    await assert.rejects(readable(REPO, { request: answering(503) }), /answered 503/u);
    await assert.rejects(readable(REPO, { request: answering(429) }), /tells neither/u);
  });

  it("lets a release through that leaves nothing out, asking nothing, or whose files anyone reads", async () => {
    const request = answering(404);
    const kept = [{ id: "endue.notes", installer: true }];
    await checkReach({ repository: REPO, list: kept, event: event(true), request });
    await checkReach({ repository: REPO, list: kept, request });
    assert.deepEqual(request.urls, []);
    await checkReach({ repository: REPO, list: LIST, event: event(false) });
    await checkReach({ repository: REPO, list: LIST, request: answering(200) });
  });

  it("stops one that leaves apps out while its files are private, saying why and both ways out", async () => {
    const stop = checkReach({ repository: REPO, list: LIST, event: event(true) });
    await assert.rejects(stop, (error) => {
      assert.equal(error.message, stopMessage(REPO, ["endue.weather", "endue.atlas"]));
      return true;
    });
    const words = stopMessage(REPO, ["endue.weather", "endue.atlas"]);
    assert.match(words, /^This release stops before it builds\./u);
    assert.match(
      words,
      /leaves 2 official apps out of the installer \(endue\.weather, endue\.atlas\)/u,
    );
    assert.match(words, /cannot be read without credentials while endue-ai\/endue is private/u);
    assert.match(words, /make the release files readable without credentials/u);
    assert.match(words, /put these 2 apps back into the installer for this release/u);
    assert.match(words, /scripts\/release-apps\.json/u);
    const one = stopMessage(REPO, ["endue.weather"]);
    assert.match(one, /leaves 1 official app out .* downloads it from/u);
    assert.match(one, /put this app back/u);
    const many = Array.from({ length: 14 }, (_, n) => `endue.app${n}`);
    assert.match(stopMessage(REPO, many), /\(endue\.app0, .*endue\.app4 and 9 more\)/u);
  });

  it("stops one that leaves apps out when it cannot tell, and says so", async () => {
    const stop = checkReach({ repository: REPO, list: LIST, request: answering(500) });
    await assert.rejects(stop, (error) => {
      assert.match(
        error.message,
        /could not tell whether this release's files on GitHub can be read/u,
      );
      assert.match(error.message, /GitHub answered 500/u);
      assert.match(error.message, /put these 2 apps back into the installer/u);
      assert.match(error.message, /run it again once GitHub answers/u);
      return true;
    });
  });

  it("acts only in GitHub Actions, on the run's repository and this checkout's list", async () => {
    await guardRelease({}, answering(404));
    await guardRelease({ GITHUB_ACTIONS: "true" }, answering(404));
    await guardRelease({
      GITHUB_REPOSITORY: REPO,
      GITHUB_EVENT_PATH: actions(true).GITHUB_EVENT_PATH,
    });
    await guardRelease(actions(false));
    await assert.rejects(guardRelease(actions(true)), /endue-ai\/endue is private/u);
    const script = fileURLToPath(new URL("./release-reach.mjs", import.meta.url));
    const run = spawnSync("node", [script], {
      encoding: "utf8",
      env: { ...process.env, ...actions(true) },
    });
    assert.equal(run.status, 1);
    assert.match(run.stderr, /^release-reach: This release stops before it builds\./u);
  });
});
