/**
 * Her lines to the open phone pages while the person is away (ADR 0646): what she would say first
 * goes to a paired page through phone.tell, which answers how many pages it reached, so the gate
 * (`attention/gate.ts`) holds it only when none took it. Where no page did, the chat the person
 * writes to her in may (`alsoTell`, ADR 0960). Mounted once by the shell, kept under the desk's
 * attention state, where `gateFor` finds it; a desk without the phone page takes none.
 */
import type { BridgeClient, PhoneTellKind } from "@endue-ai/bridge";

export interface PhoneTell {
  /** Her line to every open page now; whether one took it. */
  tell(text: string, kind: PhoneTellKind): Promise<boolean>;
}

const mounted = new WeakMap<object, PhoneTell>();
type Tell = (text: string) => Promise<boolean>;
const others = new WeakMap<object, Tell>();

/** Where her line goes when no phone page took it, kept under `key`; answers what takes it away. */
export function alsoTell(key: object, tell: Tell): () => void {
  others.set(key, tell);
  return () => {
    if (others.get(key) === tell) others.delete(key);
  };
}

/** The phone pages kept under `key` (the desk's attention state), once mounted. */
export function phoneOf(key: object): PhoneTell | undefined {
  return mounted.get(key);
}

/** Tell the open pages through `core`, kept under `key`; answers what takes it away. */
export function mountPhoneTell(core: Pick<BridgeClient, "call">, key: object): () => void {
  const phone: PhoneTell = {
    tell: async (text, kind) => {
      const taken = await core.call("phone.tell", { text, kind }).then(
        ({ delivered }) => delivered > 0,
        () => false,
      );
      return taken || ((await others.get(key)?.(text)) ?? false);
    },
  };
  mounted.set(key, phone);
  return () => {
    if (mounted.get(key) === phone) mounted.delete(key);
  };
}
