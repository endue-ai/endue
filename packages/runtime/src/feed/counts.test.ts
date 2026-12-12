// The feed counts what came of its items, per source and day (ADR 0629, #1310).
import { describe, expect, it } from "vitest";
import { dayOf } from "../eris/manner";
import { Counts } from "./counts";

const DAY = 24 * 60 * 60 * 1000;
const T0 = new Date(2026, 11, 14, 9).getTime();

describe("the feed's counts", () => {
  it("counts per source and day, kept 90 days, read back", () => {
    const counts = new Counts();
    counts.add("mail", "said", T0);
    counts.add("mail", "said", T0 + 1000);
    counts.add("mail", "dismissed", T0 + 2000);
    counts.add("calendar", "shown", T0);
    counts.add("calendar", "taken", T0 + DAY);
    counts.add("pace", "quieted", T0 + DAY);
    expect(counts.day(dayOf(T0))).toEqual({
      mail: { said: 2, dismissed: 1 },
      calendar: { shown: 1 },
    });
    const back = new Counts(JSON.parse(JSON.stringify(counts.toJSON())));
    expect(back.day(dayOf(T0 + DAY))).toEqual({ calendar: { taken: 1 }, pace: { quieted: 1 } });
    back.prune(T0 + 91 * DAY);
    expect(back.day(dayOf(T0))).toEqual({});
    expect(back.day(dayOf(T0 + DAY))).toEqual({});
    expect(new Counts("not counts").day(dayOf(T0))).toEqual({});
  });
});
