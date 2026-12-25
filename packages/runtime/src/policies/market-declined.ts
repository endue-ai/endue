/**
 * The apps the person said no to today (ADR 0839): a cancelled review, or Undo on an official app
 * installed at once (ADR 0901). Kept in the runtime's store by id with the person's day, local
 * YYYY-MM-DD; an earlier day's entries go at the next no. Eris is not offered them again that day.
 */
import type { BridgeClient } from "@endue-ai/bridge";

/** The runtime's store key. */
export const DECLINED = "market.declined";

/** A date as the person's day, YYYY-MM-DD in local time. */
export const dayOf = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

export interface MarketDeclines {
  /** Whether the person said no to `id` today. */
  declinedToday(id: string): Promise<boolean>;
  /** Keep the person's no to `id` for today. */
  decline(id: string): Promise<void>;
}

export function marketDeclines(
  bridge: Pick<BridgeClient, "call">,
  now: () => Date = () => new Date(),
): MarketDeclines {
  const declined = async (): Promise<Record<string, string>> => {
    try {
      const kept = (await bridge.call("store.get", { key: DECLINED })) as { value?: unknown };
      const value = kept.value;
      return value && typeof value === "object" ? (value as Record<string, string>) : {};
    } catch {
      return {};
    }
  };
  return {
    declinedToday: async (id) => (await declined())[id] === dayOf(now()),
    decline: async (id) => {
      const today = dayOf(now());
      const kept = Object.fromEntries(
        Object.entries(await declined()).filter(([, day]) => day === today),
      );
      await bridge
        .call("store.set", { key: DECLINED, value: { ...kept, [id]: today } })
        .catch(() => undefined);
    },
  };
}
