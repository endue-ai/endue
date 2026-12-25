import { existsSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type AliasOptions, build, type ViteDevServer } from "vite";

// The fixture pages and the two kits, each as one script, the way the desk ships them (its web build,
// and dist/ of packages/app-sdk and packages/ui). Served as modules, a page of the shell asked for
// 1,600 files, and one server answered them again for every test of every worker: most of a test's time
// went there. A page whose test stands in for one of its modules asks for them with ?modules=1.

const fixture = fileURLToPath(new URL("./fixture/", import.meta.url));

const TYPES: Record<string, string> = {
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
};

type Files = Map<string, string | Uint8Array>;

/** Bundle `entry`; its files by name, the script `<name>.js` and the styles, if any, `<name>.css`. */
async function bundle(name: string, entry: string, alias: AliasOptions): Promise<Files> {
  const built = await build({
    configFile: false,
    root: fixture,
    base: `/_bundle/${name}/`,
    resolve: { alias },
    logLevel: "error",
    build: {
      write: false,
      minify: false,
      target: "es2022",
      modulePreload: false,
      rolldownOptions: {
        input: { [name]: entry },
        preserveEntrySignatures: "strict",
        output: {
          format: "es",
          codeSplitting: false,
          entryFileNames: "[name].js",
          assetFileNames: "[name][extname]",
        },
      },
    },
  });
  const outputs = Array.isArray(built) ? built : [built];
  return new Map(
    outputs.flatMap((one) =>
      "output" in one
        ? one.output.map(
            (file) => [file.fileName, "code" in file ? file.code : file.source] as const,
          )
        : [],
    ),
  );
}

/**
 * Serve each page of the fixture folder with its script bundled, and `kits` (address to source) as
 * bundles. Each is made once, when it is first asked for. `alias` is the server's own.
 */
export function bundles(kits: Record<string, string>, alias: AliasOptions) {
  const made = new Map<string, Promise<Files>>();
  const files = (name: string, entry: string) => {
    let one = made.get(name);
    if (!one) {
      one = bundle(name, entry, alias);
      made.set(name, one);
    }
    return one;
  };
  return {
    name: "desk-bundles",
    configureServer(server: ViteDevServer) {
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url ?? "/", "http://fixture");
        const answer = (type: string, body: string | Uint8Array) => {
          res.setHeader("Access-Control-Allow-Origin", "*");
          res.setHeader("Content-Type", type);
          res.setHeader("Cache-Control", "no-store");
          res.end(body);
        };
        try {
          const kit = kits[url.pathname];
          if (kit) {
            const name = url.pathname.replace(/^.*\/|\.js$/g, "");
            const script = (await files(name, kit)).get(`${name}.js`);
            if (script === undefined) return next();
            return answer("text/javascript", script);
          }
          const [, name = "", path = ""] = /^\/_bundle\/([\w-]+)\/(.+)$/.exec(url.pathname) ?? [];
          if (name) {
            const file = (await files(name, join(fixture, `${name}.ts`))).get(path);
            if (file === undefined) return next();
            return answer(TYPES[extname(path)] ?? "application/octet-stream", file);
          }
          const page = /^\/([\w-]+)\.html$/.exec(url.pathname)?.[1];
          if (!page || url.searchParams.has("modules")) return next();
          const html = join(fixture, `${page}.html`);
          if (!existsSync(html)) return next();
          const text = readFileSync(html, "utf8");
          const entry = /<script type="module" src="\.\/([\w-]+)\.ts"><\/script>/.exec(text)?.[1];
          if (!entry) return next();
          const has = await files(entry, join(fixture, `${entry}.ts`));
          const styles = has.has(`${entry}.css`)
            ? `<link rel="stylesheet" href="/_bundle/${entry}/${entry}.css">`
            : "";
          return answer(
            "text/html",
            text
              .replace(`src="./${entry}.ts"`, `src="/_bundle/${entry}/${entry}.js"`)
              .replace("</head>", `${styles}</head>`),
          );
        } catch (error) {
          next(error);
        }
      });
    },
  };
}
