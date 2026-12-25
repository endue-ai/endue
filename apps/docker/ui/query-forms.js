// What each list's search understands, as the `?` at the end of the search field shows it (AW-04):
// one form a line, with what it does. The forms are exactly the term keys query.js knows for that
// list (`keys`), plus words and a leading minus; tests/view.test.ts holds the two together.

import { t } from "./words.js";

/** @typedef {{ form: string, keys: string[], says: string }} Form `says` reads in the desk's language when it is read. */

/** One form: what it says is the message `id`, read when asked. */
const form = (
  /** @type {string} */ example,
  /** @type {string[]} */ keys,
  /** @type {string} */ id,
) => ({
  form: example,
  keys,
  get says() {
    return t(id);
  },
});

const words = (/** @type {string} */ example, /** @type {string} */ list) =>
  form(example, [], `filter.words.${list}`);
const not = (/** @type {string} */ example) => form(example, [], "filter.not");

/** @type {Record<string, Form[]>} */
export const FORMS = {
  containers: [
    words("web", "containers"),
    form("is:running", ["is"], "filter.containers.is"),
    form("state:exited", ["state"], "filter.containers.state"),
    form("health:healthy", ["health"], "filter.containers.health"),
    form("project:shop", ["project", "stack"], "filter.containers.project"),
    form("service:db", ["service"], "filter.containers.service"),
    form("image:postgres", ["image"], "filter.containers.image"),
    form("name:web", ["name"], "filter.containers.name"),
    form("id:4f53", ["id"], "filter.containers.id"),
    form("port:8080", ["port"], "filter.containers.port"),
    not("-is:running"),
  ],
  compose: [words("shop", "compose")],
  images: [
    words("postgres", "images"),
    form("is:dangling", ["is"], "filter.images.is"),
    form("repo:acme", ["repo", "repository"], "filter.images.repo"),
    form("tag:17", ["tag"], "filter.images.tag"),
    form("id:9431", ["id"], "filter.images.id"),
    not("-is:dangling"),
  ],
  volumes: [
    words("data", "volumes"),
    form("is:anonymous", ["is"], "filter.volumes.is"),
    form("project:shop", ["project", "stack"], "filter.volumes.project"),
    form("driver:local", ["driver"], "filter.volumes.driver"),
    not("-is:anonymous"),
  ],
  networks: [
    words("shop", "networks"),
    form("is:internal", ["is"], "filter.networks.is"),
    form("project:shop", ["project", "stack"], "filter.networks.project"),
    form("driver:bridge", ["driver"], "filter.networks.driver"),
    not("-is:builtin"),
  ],
};
