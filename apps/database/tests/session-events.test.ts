// What is kept of a session that closed (ui/session/events.js): nothing, so a session a pass or a
// poll opened for one statement leaves no trace in the frame.
import { expect, it } from "vitest";
import { hearEvents } from "../ui/session/events.js";

it("a closed session is forgotten", () => {
  let emit: (event: unknown) => void = () => {};
  const bridge = {
    onEvent: (listener: (event: unknown) => void) => {
      emit = listener;
    },
  };
  const own = new Set(["s-1", "s-2"]);
  const sinks = new Map([["s-1", ["NOTICE:  x"]]]);
  const answered = new Map([["s-1", 3]]);
  const keeper = { closed: () => {}, ownerOf: () => undefined };
  hearEvents(bridge as never, { own, sinks, answered, keeper });
  emit({ event: "db.closed", data: { sessionId: "s-1", reason: "closed" } });
  expect([...own]).toEqual(["s-2"]);
  expect([sinks.size, answered.size]).toEqual([0, 0]);
});
