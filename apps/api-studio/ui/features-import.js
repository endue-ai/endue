// Bringing requests in and taking them out: an API description (OpenAPI or Swagger, JSON or YAML)
// or a HAR file, from a file, a URL or pasted text, written as a new collection on disk; and any
// request as code in a dozen languages, its secrets hidden unless asked.

import { sendContext } from "./actions.js";
import { codeGen } from "./codegen-view.js";
import {
  COLLECTION_FILE,
  ENV_DIR,
  ENV_EXT,
  envFile,
  FOLDER_FILE,
  freeName,
  groupFile,
  join,
  REQUEST_EXT,
  requestFile,
  text,
} from "./collection-fs.js";
import { h } from "./dom.js";
import { COLORS } from "./environments.js";
import { dialog } from "./menu.js";
import { newRequest, pair } from "./model.js";
import { fromHar, fromSpec, isSpec, readSpec, refusal } from "./openapi.js";
import { saidText } from "./result-words.js";
import { bodyText, prepare, readResponse, whyFailed } from "./send.js";
import { t } from "./words.js";

/**
 * @typedef {import("./studio.js").Studio} Studio
 * @typedef {import("./openapi.js").Imported} Imported
 */

/** What a text holds: an API description, a HAR file, or nothing known. @param {string} raw @param {"openapi" | "swagger" | "har"} [kind] */
export function understand(raw, kind) {
  const doc = readSpec(raw);
  if (
    isSpec(doc) &&
    (!kind || (kind === "openapi" && doc.openapi) || (kind === "swagger" && doc.swagger))
  )
    return fromSpec(doc);
  if ((!kind || kind === "har") && Array.isArray(doc?.log?.entries)) return fromHar(doc);
  throw refusal("import.notKnown", "Not an OpenAPI or Swagger description, nor a HAR file.");
}

/** What an error says on the page. @param {any} error */
const why = (error) => (error?.said ? saidText(error.said) : String(error?.message ?? error));

/** Write an import as a new collection folder in `parent`. @param {Studio} S @param {string} parent @param {Imported} imp */
export async function writeImport(S, parent, imp) {
  const files = S.collections.files;
  const root = await freeName(files, parent, imp.name, "", parent);
  await files.mkdir(root, root);
  const empty = { headers: [], scripts: { pre: "", post: "" } };
  await files.write(
    join(root, COLLECTION_FILE),
    text(
      groupFile({ name: imp.name, auth: imp.auth, vars: imp.vars, docs: imp.docs, ...empty }, true),
    ),
    root,
  );
  for (const [n, env] of imp.envs.entries()) {
    const path = await freeName(files, join(root, ENV_DIR), env.name, ENV_EXT, root);
    await files.write(
      path,
      text(
        envFile({
          path,
          name: env.name,
          color: COLORS[n % COLORS.length],
          vars: env.vars.map((v) => ({
            ...pair({ key: v.key, value: v.value }),
            ...(v.secret ? { secret: true } : {}),
          })),
        }),
      ),
      root,
    );
  }
  let seq = 0;
  for (const folder of imp.folders) {
    const dir = await freeName(files, root, folder.name, "", root);
    await files.write(
      join(dir, FOLDER_FILE),
      text(
        groupFile(
          {
            name: folder.name,
            auth: { type: "inherit" },
            vars: [],
            docs: folder.docs,
            seq: ++seq,
            ...empty,
          },
          false,
        ),
      ),
      root,
    );
    for (const req of folder.requests)
      await files.write(
        await freeName(files, dir, req.name, REQUEST_EXT, root),
        text(requestFile(req)),
        root,
      );
  }
  for (const req of imp.requests)
    await files.write(
      await freeName(files, root, req.name, REQUEST_EXT, root),
      text(requestFile({ ...req, seq: ++seq })),
      root,
    );
  return S.collections.open(root);
}

/** @param {Studio} S */
export function installImport(S) {
  const readPath = async (/** @type {string} */ path) => {
    if (typeof path !== "string" || !path.trim() || /[?*]/u.test(path) || path.includes("\0"))
      throw new Error("Choose an exact API description file path.");
    const scope = { permission: "fs:read", paths: [path] };
    const read = () => S.ctx.bridge.call("fs.read", { path, encoding: "utf8", scope });
    try {
      return String((await read())?.content ?? "");
    } catch (error) {
      if (/** @type {{ code?: string }} */ (error)?.code !== "permission_denied") throw error;
      const answer = await S.ctx.bridge.call("perm.request", {
        permission: scope,
        reason: t("import.permission"),
      });
      if (!answer?.granted) throw error;
      return String((await read())?.content ?? "");
    }
  };

  const keepImport = async (/** @type {Imported} */ imp) => {
    const count = imp.requests.length + imp.folders.reduce((n, f) => n + f.requests.length, 0);
    const picked = await S.ctx.bridge.call("dialog.open", {
      kind: "folders",
      intent: "destination",
      title: t("import.where", { name: imp.name.slice(0, 140), count }),
    });
    const parent = picked?.cancelled ? undefined : picked?.paths?.[0];
    if (!parent) return { imported: 0, cancelled: true };
    const coll = await writeImport(S, parent, imp);
    if (coll) {
      // Secret values go to the desk's store; the environment files hold only their names.
      for (const made of imp.envs) {
        const env = coll.envs.find((e) => e.name === made.name);
        if (env && made.vars.some((v) => v.secret && v.value))
          await S.envs?.save(
            coll,
            env,
            env.vars.map((v) => ({
              ...v,
              value: made.vars.find((m) => m.key === v.key)?.value ?? v.value,
            })),
          );
      }
      S.collections.openGroup(coll, coll.path);
      if (coll.envs[0]) await S.envs?.use(coll, coll.envs[0].name);
    }
    S.app.layout({ rail: "collections", side: true });
    S.app.toast(t("import.done", { count, name: imp.name }), "ok");
    return { imported: count };
  };

  S.importFile = async (
    /** @type {string} */ path,
    /** @type {"openapi" | "swagger" | "har" | undefined} */ kind,
  ) => keepImport(understand(await readPath(path), kind));

  /** Ask for a description and where to keep it, then write and open the collection. @param {"file" | "url" | "paste"} how */
  S.importSpec = async (how = "file") => {
    let raw = "";
    if (how === "file") {
      const chosen = await S.ctx.bridge
        .call("dialog.open", {
          title: t("import.pickTitle"),
          filters: [{ name: t("import.fileKind"), extensions: ["json", "yaml", "yml", "har"] }],
        })
        .catch(() => undefined);
      const path = chosen?.cancelled ? undefined : chosen?.paths?.[0];
      if (!path) return;
      try {
        raw = await readPath(path);
      } catch (error) {
        S.app.toast(t("import.readFailed", { error: why(error) }), "error");
        return;
      }
    } else {
      const area = /** @type {HTMLTextAreaElement} */ (
        h("textarea.desk-field.as-paste", {
          spellcheck: "false",
          "aria-label": how === "url" ? "URL" : t("import.description"),
          placeholder:
            how === "url"
              ? "https://petstore3.example.com/api/v3/openapi.json"
              : "openapi: 3.1.0\ninfo:\n  title: …",
        })
      );
      const answer = await dialog({
        title: t(how === "url" ? "import.urlTitle" : "import.pasteTitle"),
        className: "is-wide",
        body: [
          h("p.as-dialog-text", null, t(how === "url" ? "import.urlHint" : "import.pasteHint")),
          area,
        ],
        actions: [
          { label: t("dialog.cancel"), value: () => undefined },
          { label: t("import.import"), kind: "desk-btn-primary", value: () => area.value.trim() },
        ],
        focus: "textarea",
      });
      if (!answer) return;
      if (how === "url") {
        const { prep } = prepare(
          newRequest({
            url: answer,
            headers: [pair({ key: "Accept", value: "application/json, application/yaml, */*" })],
          }),
          { scopes: [] },
        );
        const res = readResponse(
          await S.engine.send(prep, { verbose: false }).promise,
          prep,
          "",
          [],
        );
        if (res.error || res.status >= 400)
          return S.app.toast(
            t("import.fetchFailed", { error: whyFailed(res) || res.status }),
            "error",
          );
        raw = bodyText(res);
      } else raw = answer;
    }
    /** @type {Imported} */
    let imp;
    try {
      imp = understand(raw);
    } catch (error) {
      S.app.toast(t("import.readFailed", { error: why(error) }), "error");
      return;
    }
    try {
      await keepImport(imp);
    } catch (error) {
      S.app.toast(t("import.writeFailed", { error: why(error) }), "error");
    }
  };

  const imports = S.importMenu;
  S.importMenu = () => [
    ...(imports?.() ?? []),
    "-",
    { label: t("import.file"), icon: "import", run: () => S.importSpec("file") },
    { label: t("import.url"), icon: "link", run: () => S.importSpec("url") },
    { label: t("import.paste"), icon: "code", run: () => S.importSpec("paste") },
  ];
  const home = S.homeActions;
  S.homeActions = () => [
    ...home(),
    {
      icon: "upload",
      label: t("import.home"),
      text: t("import.homeText"),
      run: () => S.importSpec("file"),
    },
  ];

  /** Show a request as code. @param {import("./app.js").Tab} tab */
  S.showCode = async (tab) => {
    const { prep, missing } = prepare(tab.req, sendContext(S, tab));
    await dialog({
      title: t("code.title"),
      className: "is-code",
      body: codeGen(prep, { missing, onCopy: (text) => S.copy(text, t("code.copied")) }),
      actions: [{ label: t("code.done"), kind: "desk-btn-primary", value: () => true }],
    });
  };
}
