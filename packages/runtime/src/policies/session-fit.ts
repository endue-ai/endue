/**
 * The session record within what the store takes of one value (`store-value.ts`). The open files, the
 * desktops and the windows stay small; the history of notices grows, to 200 of any length. A record
 * too large is not saved at all, and the next start comes up with the windows of an older one. So the
 * notices take the room the rest leaves, the newest first. One that finds none, an old one or one too
 * long by itself, is not in the record; the notification centre has it until the desk ends.
 */
import { sizeOf, VALUE_MOST } from "../store-value";

/** `record` with the newest of its notices (oldest first in it) that the store takes with the rest. */
export function fitting<T extends { notices: readonly unknown[] }>(record: T): T {
  if (sizeOf(record) <= VALUE_MOST) return record;
  // Each notice comes with a comma but the first, whose room is added here.
  let room = VALUE_MOST - sizeOf({ ...record, notices: [] }) + 1;
  const kept = [...record.notices].reverse().filter((notice) => {
    const size = sizeOf(notice) + 1;
    if (size > room) return false;
    room -= size;
    return true;
  });
  return { ...record, notices: kept.reverse() };
}
