import type { DocumentRoster } from "./types";

/** A roster belongs to one space editor. A refused read can be retried without losing the draft. */
export function documentRoster(
  fetch: () => Promise<DocumentRoster>,
  live: () => boolean,
  changed: () => void,
) {
  const state: { value?: DocumentRoster; loading: boolean; error: string } = {
    loading: false,
    error: "",
  };
  async function load() {
    if (state.loading || state.value) return;
    state.loading = true;
    state.error = "";
    changed();
    try {
      const result = await fetch();
      if (live()) state.value = result;
    } catch (e) {
      if (live()) state.error = e instanceof Error ? e.message : String(e);
    } finally {
      state.loading = false;
      if (live()) changed();
    }
  }
  return { state, load };
}

export function explicitGrants(ids: string[], roster: DocumentRoster, creator?: string | null) {
  const owners = new Set(
    roster.people.filter((person) => person.is_owner).map((person) => person.user_id),
  );
  const picked = ids.filter((id) => id !== creator && !owners.has(id));
  const viewer = roster.viewerId;
  if (viewer !== creator && !owners.has(viewer) && !picked.includes(viewer) && picked.length < 50)
    picked.unshift(viewer);
  return picked;
}
