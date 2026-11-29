// An answer another app asked for: its speed and its context come from the server's own counters.
import { afterEach, expect, it } from "vitest";
import { OPENAI_MODEL } from "../dev/fake-llm.mjs";
import { type Mounted, mountLive } from "./live-harness.js";

let mounted: Mounted | undefined;
afterEach(() => mounted?.close());

it("an answer the plugin did not ask for still shows its speed and context", async () => {
  mounted = await mountLive({ servers: ["llama"], tokenMs: 10 });
  const { begin, bridge, fake, foreign, live, pass, readings } = mounted;
  await begin();
  expect(live.latest()?.answering).toBe(false);

  const answer = await foreign(OPENAI_MODEL.id);
  await pass(1000);
  const first = readings(OPENAI_MODEL.id);
  expect(live.latest()?.answering).toBe(true);
  for (let i = 0; i < 4; i++) await answer.read();
  await pass(1000);
  const second = readings(OPENAI_MODEL.id);
  await answer.cancel();

  expect(second.generation).toMatchObject({
    unit: "tokens/s",
    source: "llama.cpp /slots n_decoded",
  });
  expect((second.generation as { value: number }).value).toBeGreaterThan(0);
  const used = [first.context, second.context] as { value: number; source: string }[];
  expect(used.map((u) => u.source)).toEqual(Array(2).fill("llama.cpp /slots n_prompt_tokens"));
  expect(used[1]?.value).toBeGreaterThan(used[0]?.value ?? Number.NaN);

  // The only chat request the server saw is the test's, and the plugin posted nothing.
  expect(fake.requests.filter((r) => r.path === "/v1/chat/completions")).toHaveLength(1);
  const sent = bridge.calls
    .filter((c) => c.method === "net.send")
    .map((c) => Buffer.from(c.params.data, "base64").toString("utf8").split(" ")[0]);
  expect(new Set(sent)).toEqual(new Set(["GET"]));
});
