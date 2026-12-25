/** For tests: a start opens only the windows that were open before (ADR 0456), so a test opens its own. */
import type { Runtime } from "../runtime-api";

/** Open the windows of `ids`, or of every app that is on, once the desk has started. */
export async function openApps({ apps }: Pick<Runtime, "apps">, ids?: string[]): Promise<void> {
  await apps?.ready;
  for (const id of ids ?? apps?.mounted() ?? []) apps?.wake(id);
}
