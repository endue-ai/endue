// What each list's search understands, as the `?` at the end of the search field shows it (AW-04):
// one form a line, with what it does. The forms are exactly the term keys query.js knows for that
// list (`keys`), plus words and a leading minus; tests/view.test.ts holds the two together.

/** @typedef {{ form: string, keys: string[], says: string }} Form */

const words = (/** @type {string} */ example, /** @type {string} */ where) => ({
  form: example,
  keys: [],
  says: `Words: ${where} holds each of them`,
});
const not = (/** @type {string} */ form) => ({
  form,
  keys: [],
  says: "A leading minus leaves out what a form finds",
});

/** @type {Record<string, Form[]>} */
export const FORMS = {
  containers: [
    words("web", "the name, service, project, image, id, status or a port"),
    {
      form: "is:running",
      keys: ["is"],
      says: "Running; also is:stopped, is:paused, is:unhealthy, is:standalone",
    },
    {
      form: "state:exited",
      keys: ["state"],
      says: "In Docker's state, or a bucket of the overview",
    },
    {
      form: "health:healthy",
      keys: ["health"],
      says: "Health: healthy, unhealthy, starting, none",
    },
    { form: "project:shop", keys: ["project", "stack"], says: "Started by a Compose project" },
    { form: "service:db", keys: ["service"], says: "One Compose service" },
    { form: "image:postgres", keys: ["image"], says: "Made from an image whose name holds it" },
    { form: "name:web", keys: ["name"], says: "A name that holds it" },
    { form: "id:4f53", keys: ["id"], says: "An id that starts with it" },
    { form: "port:8080", keys: ["port"], says: "Publishes or exposes the port" },
    not("-is:running"),
  ],
  compose: [words("shop", "the project's name or a file's path")],
  images: [
    words("postgres", "the reference, repository, tag or id"),
    { form: "is:dangling", keys: ["is"], says: "Untagged; also is:unused, is:used" },
    { form: "repo:acme", keys: ["repo", "repository"], says: "A repository that holds it" },
    { form: "tag:17", keys: ["tag"], says: "Exactly this tag" },
    { form: "id:9431", keys: ["id"], says: "An id that starts with it" },
    not("-is:dangling"),
  ],
  volumes: [
    words("data", "the name, driver or project"),
    { form: "is:anonymous", keys: ["is"], says: "Anonymous; is:named for the others" },
    { form: "project:shop", keys: ["project", "stack"], says: "Made by a Compose project" },
    { form: "driver:local", keys: ["driver"], says: "Exactly this driver" },
    not("-is:anonymous"),
  ],
  networks: [
    words("shop", "the name, driver, scope or project"),
    { form: "is:internal", keys: ["is"], says: "Internal; also is:builtin" },
    { form: "project:shop", keys: ["project", "stack"], says: "Made by a Compose project" },
    { form: "driver:bridge", keys: ["driver"], says: "Exactly this driver" },
    not("-is:builtin"),
  ],
};
