// What the lists' cells say (AW-07): a container's status without its exit code, a Compose
// project's status in words, and its files from the home folder with long paths cut in the middle.

import { describe, expect, it } from "vitest";
import { composeWords, filesWords, shortPath, statusWords } from "../ui/cell-words.js";
import { useEnglish } from "./words";

useEnglish();

describe("the cells' words", () => {
  it("status words drop the exit code", () => {
    expect(
      [
        "Up 6 hours",
        "Up 6 hours (healthy)",
        "Up About an hour",
        "Exited (137) 2 days ago",
        "Exited (0) About a minute ago",
        "Up 2 minutes (Paused)",
        "Restarting (1) 3 seconds ago",
        "Created",
        "",
      ].map(statusWords),
    ).toEqual([
      "Up 6 hours",
      "Up 6 hours (healthy)",
      "Up about an hour",
      "Exited 2 days ago",
      "Exited about a minute ago",
      "Paused, up 2 minutes",
      "Restarting 3 seconds ago",
      "Created",
      "",
    ]);
  });

  it("compose status reads in words", () => {
    expect(
      [
        "running(1)",
        "running(2)",
        "exited(4), running(1)",
        "paused(1), restarting(2)",
        "created(1)",
        "",
      ].map(composeWords),
    ).toEqual([
      "1 running",
      "2 running",
      "4 exited, 1 running",
      "1 paused, 2 restarting",
      "1 created",
      "",
    ]);
  });

  it("paths start at the home folder and lose their middle when long", () => {
    // A home path, on a Mac, on Linux and root's.
    expect(shortPath("/Users/me/demo/compose.yaml")).toBe("~/demo/compose.yaml");
    expect(shortPath("/Users/me/Project/endue/Desk/apps/local/compose.yaml")).toBe(
      "~/Project/…/local/compose.yaml",
    );
    expect(shortPath("/home/dev/stacks/mail/compose.yml")).toBe("~/stacks/mail/compose.yml");
    expect(shortPath("/root/compose.yaml")).toBe("~/compose.yaml");
    // A path outside home keeps its root.
    expect(shortPath("/opt/stacks/mail/compose.yaml")).toBe("/opt/stacks/mail/compose.yaml");
    expect(shortPath("/srv/apps/team/web/deploy/compose.yaml")).toBe("/srv/…/deploy/compose.yaml");
    // One file, two, three, none: the first, then how many more; the title has them all whole.
    const one = ["/Users/me/demo/compose.yaml"];
    const three = [
      "/Users/me/shop/compose.yaml",
      "/Users/me/shop/compose.override.yaml",
      "/opt/shared/compose.base.yaml",
    ];
    expect(filesWords(one)).toEqual({ text: "~/demo/compose.yaml", title: one[0] });
    expect(filesWords(three.slice(0, 2)).text).toBe("~/shop/compose.yaml +1 file");
    expect(filesWords(three)).toEqual({
      text: "~/shop/compose.yaml +2 files",
      title: three.join("\n"),
    });
    expect(filesWords([])).toEqual({ text: "–", title: "" });
  });
});
