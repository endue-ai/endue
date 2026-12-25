# @endue-ai/create-app

Writes an endue app folder of the kind asked for. It passes `endue app validate` and carries one test
that `endue app test` runs.

Layer: Apps (see `docs/architecture.md`). Guide: `docs/apps/authoring.md`.

## Use

From this repository; the package is not on npm yet (then it is `pnpm create @endue-ai/app <folder>`):

```bash
pnpm --filter @endue-ai/create-app build
node packages/create-app/dist/create-app.js ../my-app --kind view --id example.my-app
```

`<folder>` must be missing or empty. `--kind` is `ui` (default; laid out like
`examples/app-hello-ui`), `logic` (a Rust component of `desk:host`, like `app-hello-wasm`),
`connector` (a Rust component of `desk:connector`, like `app-hello-connector`), `view` (like
`app-hello-view`), `policy` or `theme` (like `app-hello-theme`, its test using the SDK host). `--id` defaults to `local.<folder>`, the id endue gives a folder without
one; `--name` to the folder name as words; `--description` is optional. The Rust kinds carry
`specs/wit` in `wit/` and build with `cargo build --release` for `wasm32-wasip2`. Exit codes as in
`endue`: 0 ok, 1 the folder was not written, 2 usage.

For a web-only chart, add `--preset visualization` to the scaffold command. Edit the files in
`ui/` or update the chart through the generated `set-data` command. Run the same CLI with
`install ../my-app` for a `local.*` UI app. Reopen Desk and find it in the launcher.

## Public API

- `main(argv, io)`: the command, with `io` as `{ cwd, out, err, desk? }`; `USAGE` is its help text.
- `KINDS`: one entry per kind (`about`, `render`, `build`, `dev`, `after`); a new kind is one entry.
- `renderApp({ id, name, description?, kind?, preset? })`: every file of the folder, path → text.
- `writeApp(dir, files)`: write them into a missing or empty folder, or throw `FolderError`.
- `defaultId(folder)`, `defaultName(folder)`, `checkId(id)`: the defaults and the manifest id rule.

## Testing

`pnpm exec vitest run packages/create-app` checks the manifests, templates and local installer.
`cargo test -p desk-cli --test templates` validates and tests the built scaffolds.
