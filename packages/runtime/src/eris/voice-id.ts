/**
 * The voice endue AI reads her lines in, as its latest clip named it (ADR 0883). Her answers and her
 * acks share it: an ack kept in another voice is never said, and is made again in this one. It is
 * unknown until endue AI has read something this run; a clip that names no voice counts as `""`.
 */
export interface SpokenVoice {
  /** The voice of endue AI's latest clip this run, or undefined before its first. */
  now(): string | undefined;
  /** A clip came in `voice` (undefined: it named none). */
  heard(voice: string | undefined): void;
  /** `listener` hears each change of voice after the first. */
  onChange(listener: (voice: string) => void): void;
}

export function spokenVoice(): SpokenVoice {
  let current: string | undefined;
  const listeners: ((voice: string) => void)[] = [];
  return {
    now: () => current,
    heard(voice) {
      const next = voice ?? "";
      if (next === current) return;
      const before = current;
      current = next;
      if (before !== undefined) for (const listener of listeners) listener(next);
    },
    onChange(listener) {
      listeners.push(listener);
    },
  };
}
