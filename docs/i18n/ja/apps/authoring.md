> この文書は[英語版](../../../apps/authoring.md)の翻訳です。内容に相違がある場合は英語版が優先されます。

# endue アプリの作り方

endue アプリはひとつのフォルダーです。組み込み機能もまったく同じ形式を使っているため、endue 自身が画面上で行えることは、どれも自作のアプリで行えます。このページはアプリの種類とテンプレートから始め、続いて UI アプリを詳しく扱い、次にネイティブアプリ、最後にテーマを扱います。ツール（MCP）アプリには今後対応します。

## コミュニティアプリを更新する

設定、権限、保存済みの項目を引き継ぐため、マニフェストの ID を維持します。ファイル名を `app.json` にして `endue app validate <folder>` で検証します。UI のインポートは `@endue-ai/app-sdk`、インポートマップは `/_desk/app-sdk.js` に更新します。ブリッジ呼び出しと権限宣言を `specs/bridge` で確認します。Wasm コンポーネントを `specs/wit` のワールドで再ビルドし、`endue app test <folder>` を実行して新しいバージョンを公開します。デスクが管理する記録は初回起動時に変換されます。サーフェスのオリジンが変わるため、ユーザーデータを `localStorage` や IndexedDB に直接保存するアプリには、旧バージョンでのエクスポートと新バージョンでのインポートを用意してください。

## テンプレートから始める

`create-app` は、`endue app validate` を通過し、テストをひとつ持つ、いずれかの種類のアプリフォルダーを作ります（パッケージの公開後は `pnpm create @endue-ai/app`）。

```bash
pnpm --filter @endue-ai/create-app build
node packages/create-app/dist/create-app.js ../my-app --kind ui
cargo run -p desk-cli -- app validate ../my-app
cargo run -p desk-cli -- app test ../my-app
```

| 種類 | 内容 | 例 |
| --- | --- | --- |
| `ui` | サンドボックス化されたフレーム内のページ。SDK の上で動きます（このページの以降の部分） | `examples/app-hello-ui` |
| `logic` | Rust で書いた `desk:host` ワールドの Wasm コンポーネント（ADR 0019） | `examples/app-hello-wasm` |
| `connector` | アイテムを取り込む `desk:connector` ワールドの Wasm コンポーネント（ADR 0034） | `examples/app-hello-connector` |
| `view` | データとしてのビュー。何を、どのソースから表示するか。コードなし（ADR 0032） | `examples/app-hello-view` |
| `policy` | データとしてのコマンド、キー、その他のコントリビューション。コードなし（ADR 0017） | `apps/` の `desk.*` ポリシー |
| `theme` | デザインシステムの値と、それが指すフォントや画像。コードなし（「テーマを作る」、ADR 0056） | `examples/app-hello-theme` |

Rust の種類は、その言語自身のコマンドでビルドします。フォルダー内で `wasm32-wasip2` ターゲット向けに `cargo build --release` を実行します（最初に一度 `rustup target add wasm32-wasip2`）。コンポーネントは `app.json` の `entry` が指す場所にできます。

開発中のアプリを endue 上で確認するには、そのフォルダーを開発用アプリとして指定して endue を起動します。

```bash
DESK_DEV_APPS=$PWD/../my-app just dev
```

フォルダー内のファイルを保存すると、そのアプリだけが 1 秒以内にリロードされます。endue のほかの部分とアプリの状態は、そのまま保たれます。endue の起動時に空だった、または壊れていたフォルダーも、ファイルが届くか直された時点で、再起動なしに現れます。

### `endue app test` によるテスト

`endue app test <folder>` は `validate` と同じようにフォルダーを検査し、その種類に合ったホストで `tests/` を実行します。

- `ui`、`view`、`policy`、`theme`、そのほか Wasm を持たない種類：`tests/*.test.js` または `*.test.ts` を、jsdom のページ内で、SDK のテストホスト（`@endue-ai/app-sdk/testing`、後述の「テスト」を参照）上の vitest で実行します。SDK は名前でインポートし、テストするコードはテンプレートと同じく SDK をインポートしない形にしておきます（`ui/app.js` と、`defineUiApp(app)` を呼ぶ `ui/main.js`）。
- `logic` と Wasm の `connector`：各 `tests/<name>.test.json` を、ビルド済みのコンポーネントで、スクリプト化されたデスクである `desk-app-host` のハーネス上で実行します。

```json
{
  "steps": ["start", { "command": { "id": "example.my-logic.greet", "args": { "name": "Ada" } } }],
  "answers": [{ "method": "settings.get", "params": { "key": "greeting" }, "result": "Hi" }],
  "expect": {
    "calls": [
      { "method": "cmd.register", "params": { "id": "example.my-logic.greet" } },
      { "method": "cmd.answer", "params": { "result": "Hi, Ada!" } }
    ]
  }
}
```

`steps` はデスクが行うことです。ロジックアプリでは `start`、`command`（`id`、`args`）、`event`（`name`、`data`）、コネクターでは `connect`（`instance`、`settings`）と `sync`（`instance`）です。アプリが行うインポートの呼び出しは、それぞれブリッジ呼び出し `{ method, params }`（`fs.read { path }`、`cmd.answer { invocationId, result }`）として記録され、`answers` のうち `method` が一致し、呼び出しがその `params` を含む最初の項目が、`result` または `error`（`{ "code": "not_found", "message": "…" }`）で応答します。どれも応答しない呼び出しは空の応答を受け取ります。何もなし、`null`、`[]`、または新しい id で、`store.get` はアプリが保存した値を返し、ファイルとネットワークは `not_found` と `unsupported` を返します。`expect.calls` の呼び出しはその順序で行われていなければならず、コネクターの `expect.items` は同期が取り込んだアイテムの中になければなりません。いずれも、書かれた内容を含んでいれば一致とみなします。失敗すると、期待したものと、代わりに起きたことが示されます。

## フォルダー

| パス | 必須 | 用途 |
| --- | --- | --- |
| `app.json` | はい | マニフェスト。id、version、kind、entry、permissions、surfaces を記述します |
| `ui/index.html` | はい（`entry`） | endue がサンドボックス化されたフレームに読み込むページ |
| `ui/*.js`、`ui/*.css` | いいえ | アプリのコードとスタイル。エントリーからの相対パスで読み込まれます |
| `README.md` | 推奨 | アプリが何をするのか、どの権限をなぜ求めるのか |

マニフェストは `specs/app/v0/app.schema.json` に従います。

```json
{
  "id": "example.my-app",
  "version": "0.1.0",
  "kind": "ui",
  "entry": "ui/index.html",
  "permissions": [{ "permission": "fs:read", "paths": ["~/Documents/**"] }],
  "surfaces": [{ "id": "main", "title": "My app", "placement": "center" }]
}
```

id は小文字の逆ドメイン形式です（`example.my-app`）。エントリーはフォルダーの中に置きます。

## SDK

SDK は、エントリーページのインポートマップを通してインポートします。endue は SDK を `/_desk/app-sdk.js` で配信しています。

```html
<script type="importmap">
  { "imports": { "@endue-ai/app-sdk": "/_desk/app-sdk.js" } }
</script>
<script type="module" src="./main.js"></script>
```

```js
import { defineUiApp } from "@endue-ai/app-sdk";

defineUiApp({
  async mount({ appId, bridge, state }) {
    const saved = state.get() ?? { count: 0 };   // survives reloads of this surface
    state.set({ count: saved.count + 1 });
    const { grants } = await bridge.call("perm.query", {});
    bridge.onEvent((event) => console.log(event.event));
  },
});
```

`bridge.call(method, params)` でコアを呼び出します。同じティック内に行った呼び出しは、ひとつのメッセージにまとめて送られます。拒否された呼び出しは、`permission_denied` などの `code` を持つ `BridgeCallError` で reject されます。

しばらく誰の目にも触れていないサーフェス（他のウィンドウの後ろや画面の外）は、メモリを節約するためにアンロードされることがあり、再び表示されると読み込み直されます（ADR 0070）。元の状態で戻るには、残したいものを登録します。`surface.onUnload(() => ({ open, caret, scroll }))` が endue の `ui.surface.state` に 64 KiB までの JSON で応え、読み込み直したページは `surface.restored` でそれを受け取ります。プロバイダーがなければ初期状態で戻りますが、上の `state` はそのまま戻ります。

SDK は読み込まれた瞬間から endue の ping（`desk:ping`）に自分で応えるため、遅い呼び出しを待っていてもハングとは見なされません。5 秒間応答しないフレームのウィンドウには「応答なし」と「待つ」「停止」が表示され、「再読み込み」で最後の `state` とともに戻ります（#39）。

### サーフェスのオリジン

サイトを分離するエンジンがウィンドウごとにプロセスを分けられるよう、サーフェスはそれぞれ専用のオリジンで読み込まれます。macOS と Linux では `desk-app-surface://<surface>.<label>/<id>/<path>`、Windows では `http://desk-app-surface.<surface>.<label>.localhost/<id>/<path>` です。`<surface>` はサーフェスの `id`（宣言がなければ `main`）、`<label>` はアプリ ID の `-` をすべて二重にしてから `.` をひとつの `-` にしたもので、`example.my-app` は `example-my--app` になります。パスは `/<id>/` を保つので、相対 URL、`import.meta.url`、インポートマップの `/_desk/` パス、`fs.url` の URL はこれまでどおり解決されます。自分のオリジンで別のアプリの ID の下のパスを求めると 403 が返ります（ライブラリ〔ADR 0049〕と、マニフェストの `imports` に挙げたアプリ〔`"imports": ["endue.eris"]`〕は除く。その場合、そのコードはあなたのアプリとして動きます）。URL はオリジンからではなく、相対パスから組み立ててください。

### デスクの言語で表示する言葉

デスクは英語、韓国語、日本語、中国語(簡体字)、フランス語、ドイツ語を話し、どれを使うかは `desk.language` 設定が決めます(既定の `system` はコンピュータの
言語に従います)。言葉はメッセージカタログとして同梱します(ADR 0250、[手順](../../apps.md))。マニフェストで指定したフォルダ
(`"messages": "messages"`)に言語ごとの JSON ファイルを 1 つずつ置き、`en.json` は必須です。カタログは
メッセージ ID(`greeting.hello`)をテキストに、または `count` パラメータで選ぶ複数形
(`{ "one": "{count} file", "other": "{count} files" }`)に対応させます。`{name}` には同じ名前のパラメータが
入ります。ページでは `ctx.messages.t("greeting.hello", { name })` がデスクの言語、次に英語、最後に ID の
順で読みます。`ctx.messages.language()` は言語を返し、`ctx.messages.onChange` は変更を毎回知らせるので、
言葉を描き直せます。`defineUiApp` はカタログが揃ってからマウントします。形式は
`specs/app/v0/messages.schema.json` です。

## アプリのウィンドウの開き方

配置を `center` または `floating` にしたサーフェスは、デスクのキャンバス上のウィンドウか、独立した
OS ウィンドウに開きます (ADR 0205)。どちらでも同じページと API 呼び出しを使えます。ウィンドウの開き方は
サーフェスの `window` ブロックで指定します (ADR 0226)。

```json
"surfaces": [{
  "id": "main", "title": "My app", "placement": "center",
  "window": {
    "size": { "width": 480, "height": 360 },
    "minSize": { "width": 320, "height": 240 },
    "resizable": true,
    "opens": "canvas"
  }
}]
```

| ヒント | 意味 |
| --- | --- |
| `size` | ウィンドウが最初に開くときのページの大きさ (CSS ピクセル)。キャンバスではデスクのタイトルバーと枠がその上に加わります。その後は人が置いた場所に開きます |
| `minSize` | 人が縮められるページの最小の大きさ。240 × 160 以上 |
| `resizable` | `false`: ウィンドウにつかめる縁がなく、開いたときの大きさを保ちます |
| `opens` | `canvas` (既定): デスク上。`out`: セッションでウィンドウが最初に表示されるとき、専用の OS ウィンドウに |

これらはヒントです。プロファイルやセッションが保存した場所と、人が自分で行う配置 (フィル、スナップ、タイル) は、
ヒントにかかわらずキャンバス上のウィンドウの大きさを決め、ペインに分割されたウィンドウはペインに従います。
人はどのウィンドウも外に出して戻せます (パレットの「Pop out window」、Window > Move to endue（v0.3.0 では Move to Desk）)。
`DESK_APP_WINDOWS` は一回の起動のあいだマニフェストより優先されます。`off` はすべてのウィンドウをキャンバスに
残し、`on` はすべてのアプリを外に開き、アプリ ID の一覧はそれらを外に開きます。
`examples/app-hello-window` は両方の開き方をそれぞれ一つのコマンドで実行します。

外に出る、または戻る移動は、スリープからの復帰と同じくページを読み込み直します。`state` は戻り、
`surface.onUnload` が残したものも戻ります。キャンバスの外では三つの点が違います。

* ドラッグ (`ctx.dnd`) は OS ウィンドウの縁を越えません。ページ内のドラッグと OS からのファイルは
  キャンバス上と同じように届きます。ウィンドウの外で放したドラッグは効果 `none` で終わり、キャンバスで始まった
  ドラッグは OS ウィンドウには届きません。
* デスクが人に尋ねるものは、あなたのウィンドウではなくデスクのウィンドウに表示されます。`desk.palette.pick` は
  デスクを前面に出し、答えはあなたのページに返ります。権限の質問はデスクで待ちます。
* Web ビュー (`web.*`) はデスクの中だけに表示されます。ウィンドウが外に出ると終了します。

`desk.files.*` と `desk.buffers.*` はキャンバス上と同じように動きます。オープナーで開いたファイルや表示された
バッファは、OS ウィンドウのある場所に届き、そのウィンドウを使用中にします。

ウィンドウを持つアプリは、`desk.apps.open` に `{ app: ctx.appId, another: true }` を渡して新しいウィンドウを開けます。
このコマンドの `cmd:invoke` 権限が必要です。10 個開くには `{ app: ctx.appId, count: 10 }` を渡します。
応答の `windows` に新しいウィンドウの ID が入ります。それぞれが
ファイルオープナーのウィンドウと同じく独立したページで (コントリビューションの `per-file` を参照)、
アプリとして呼び出し、自分の `state` を保ち、`ctx.instance` で自分の名前を読み、個別に閉じます。
再起動後、デスクは開いていたウィンドウを同じ場所に同じ名前で開き直します。ストアはアプリの全ウィンドウで
共通なので、あるウィンドウが表示する内容はそのウィンドウ専用のキーに保存してください。

## 権限

アプリのフレームは、スクリプトだけを許可したサンドボックスで動作します。endue のページにはアクセスできず、トップレベルのナビゲーション、フォームやポップアップ、独自のネットワーク接続も使えません。あらゆる機能はブリッジを経由し、`perm.*` を除くすべてのブリッジ呼び出しには、必要な権限スコープ（`params.scope`）が付きます。コアが応答するのは、そのスコープをカバーする権限をユーザーが付与している場合だけです。

1. 要求する可能性のあるものは、すべて `app.json` の `permissions` で宣言します。
2. 必要になったその時点で要求します：`bridge.call("perm.request", { permission, reason })`。
3. 各呼び出しでは、対応するスコープをできるだけ狭くして渡します。

語彙（`fs:read`、`fs:write`、`proc:spawn`、`net:fetch`、`audio:capture`、`ui:surface`、`ui:notify`、`app:manage`、`brain:converse`、`cmd:invoke`、`cmd:advise`、`settings:read`、`log:read`、`events:subscribe`、`perm:manage`、`data:read`、`connector:manage`、`view:manage`）は `specs/app/v0/README.md` にあります。

## 自分のプロセスと自分のオリジン

いまはすべてのアプリのフレームが、endue のひとつのページとひとつのプロセスを共有しています。endue は Chromium への移行を進めており、そこでは各サーフェスが自分のプロセスで動きます（ADR 0140）。アプリのコードは何も変わりません。マニフェスト、インポートマップ、`@endue-ai/app-sdk`、ブリッジ、CSP はこのページの説明どおりです。

* 各サーフェスは `desk-app-surface` スキーム上に自分のオリジンを持ちます。アプリごとではなく、サーフェスごとです。自分のファイルは相対 URL で読み込み、ホストを決め打ちしないでください。残したいものは `localStorage` や IndexedDB ではなく `state` か `store.*` に置きます。ひとつのアプリの 2 つのウィンドウは、それらを共有しません。
* アプリのループ、リーク、クラッシュが影響するのは、そのウィンドウだけです。しばらく見えていなかったウィンドウはスリープすることがあり、`surface.onUnload` が残したものと一緒に戻ります（ADR 0142）。
* WebGPU（`navigator.gpu`）は、エンジンが Chromium になればすべての OS で使えます。いまは Linux の WebKitGTK にはなく、macOS ではバージョン 26 が必要なので、有無を確かめてフォールバックしてください。
* ワーカー、WebAssembly、`fs.url` の URL に対する `Range` 付きの `fetch` は、これまでどおり動きます（ADR 0048）。

## コントリビューション

アプリは `app.json` の `contributes` で、コードなしにデスクの既定ポリシーへ追加できます（ADR
0017）。パレットに並びキーで実行されるコマンド、キーバインド、表示ルール、開けるファイル、テーマ、既定値付きの
設定、プロファイルです。コマンド、設定、テーマの ID はアプリの ID で始めます。

```json
"contributes": {
  "commands": [{ "id": "example.my-app.new", "title": "New note" }],
  "keys": [{ "key": "Mod+Shift+N", "command": "example.my-app.new" }],
  "display": [{ "match": { "app": "example.my-app" }, "area": "right", "size": { "pixels": 360 } }],
  "files": [{ "pattern": "*.md", "app": "example.my-app" }],
  "settings": { "example.my-app.folder": { "kind": "string", "default": "~/notes" } }
}
```

自分のコマンドには `ctx.commands.on` で答え、デスクにある任意のコマンドは `ctx.commands.run` で実行します。
どちらもコアのコマンドレジストリ（`cmd.*`）を通ります。自分が提供していないコマンドを実行するには、その ID を
含む `cmd:invoke` 権限が必要です（例: `{ "permission": "cmd:invoke", "ids": ["desk.theme.*"] }`）。

```js
defineUiApp({
  mount(ctx) {
    ctx.commands.on("example.my-app.new", async () => "note-1");      // the answer
    ctx.commands.on("desk.files.visit", ({ buffer, path }) => { /* fs.read it, show it */ });
    ctx.commands.on("desk.files.save", ({ buffer, path }) => { /* fs.write it */ });
    document.querySelector("button").onclick = () => ctx.commands.run("desk.theme.toggle");
  },
});
```

ファイルを開くアプリは `desk.files.visit`、`desk.files.save`、`desk.files.revert` に答え、未保存の変更を
`desk.buffers.update { id, modified: true }` で知らせます。テーマはフレームに `--desk-*` の CSS プロパティと
`ctx.theme` として届きます。フレーム内で押したキーの組み合わせは、`preventDefault()` を呼ばない限りデスクの
キーマップに届きます。既定ポリシーとそれぞれが決めることは `apps/README.md` にあります。

コマンドや、アプリを開くファイルは、アプリが保存済みのデータを読み終える前に届くことがあります。そのとき一覧を
保存すると、前に保存した一覧が置き換わってしまいます。こうしたハンドラーは SDK の `untilRead` を通して登録すると、
読み終わるまで待ちます。`const { commands, read } = untilRead(ctx.commands)` とし、続けて
`await read(() => loadMyNotes())` と書きます。

一度に一つのファイルを表示するオープナーは、ファイルごとに専用のウィンドウで開けます。最初のサーフェスに
`"instances": "per-file"` を付けてください (ADR 0212)。デスクは人が開くファイルごとにウィンドウを開き、それぞれ
`<surface>--<n>.<label>` 上の独立したページとして、そのファイルの `desk.files.visit`、`desk.files.revert`、
`desk.buffers.show` だけを各ウィンドウに送ります。開いているファイルを開くとそのウィンドウが前面に出て、
ページ自身が開いたファイル (`desk.files.open`) はそのページのウィンドウに残ります。`ctx.instance` は
ウィンドウの名前で、`<app id>@<n>`、最初のウィンドウではアプリ ID です。どのウィンドウもアプリとして
呼び出し、その権限・設定・コマンドを使い、自分の `state` を保ちます。設定 `desk.files.window: shared` にすると、
すべてのファイルを一つのウィンドウで開きます。

## エージェント向けのコマンド

endue AI のエージェントやローカルの頭脳は、人が実行するのと同じコマンドでデスクを操作します（ADR
0088）。コマンドに `agent` を付け、何をするか、何を受け取り何を返すかを書いてください。コアはすべての呼び出しの
引数を `args` で検査し、コマンドを `cmd.tools` に載せ、デスクの頭脳ターンで ID に因んだ名前のツール
（`example_my-app_notes`）として提示します。

```json
"commands": [
  {
    "id": "example.my-app.notes",
    "title": "Notes: list",
    "description": "The notes in a folder, newest first: name, path and when each changed.",
    "args": { "type": "object", "properties": { "folder": { "type": "string" } }, "additionalProperties": false },
    "result": { "type": "array", "items": { "type": "object" } },
    "agent": true,
    "readOnly": true
  },
  { "id": "example.my-app.publish", "title": "Notes: publish", "description": "Publish a note to the web.", "agent": true, "irreversible": true }
]
```

`readOnly` は、そのコマンドがデータを返すだけで、人が持つものを何も変えないことを示します。コマンドは
エージェントではなくアプリの権限で動くので、プログラムを実行するもの、送信・削除・公開するものには
`irreversible` を付けてください。エージェントの呼び出しは、引数を見せたうえで人の承認を待ちます。
何をリスクにするかを `risk` で示してください。デスクに残りアプリで元に戻せる変更は `local`、ほかは `send`、
`destructive`、`runs` です。既定のレベルでは Eris は `local` のコマンドを確認なしで実行し、`risk` のない
コマンドは常に承認を待ちます（ADR 0464）。パレットから
引数なしで実行されるときに欠ける引数は必須にせず、ハンドラーで検査してください。実行時に登録するコマンドは
`cmd.register` で同じ項目（`description`、`argsSchema`、`resultSchema`、`agent`、`readOnly`）を
受け取り、`ctx.commands.tools()` は自分の権限が及ぶエージェント向けコマンドを一覧します。組み込みの git、
terminal、docker、calendar、database アプリが例です。

`agent` を付けたコマンドは、エージェントが人に尋ねずに実行します。アプリを入れたことが、そのアプリが
差し出すものへの人の同意だからです（ADR 0268）。付けていないコマンドは、エージェントが実行する前に人に尋ね、
`perm:manage` を宣言するアプリのコマンドはどれもエージェントが実行しません（ADR 0367）。ハンドラーは
第 2 引数で呼び出し元 `{ invocationId, caller }` を受け取ります。エージェントの呼び出し元は `agent:` か `mcp:`
で始まるので、人だけがしてよいことをコマンドはエージェントに断れます。

## ファイルの編集: 編集ティア

ファイルを開くアプリは、まず読み、編集は後から加えます（ADR 0045）。編集するようになったら、開くすべての
形式に、読み取りティアと並んで、三つのうちひとつの編集ティアを持たせます（ADR 0071）。

| 編集ティア | 約束すること | 保存するとき |
| --- | --- | --- |
| `lossless` | 変更していないファイルを保存すると同じバイトになり、編集は変えるべきバイトだけを変える | ファイルを上書きする |
| `text` | 内容は残るが、書式（コメント、空白、キーの順序）は残らないことがある | 各ファイルの最初の保存で "Save as copy"（既定）か "Overwrite" かを尋ねる |
| `read-only` | 何も保存しない | `desk.files.save` を断る |

すべての形式のティアを、README（形式ごとの読み取りティアと編集ティアの表）と、最初の編集より前のサーフェスに
示します。サーフェスでは `@endue-ai/ui` の `desk-edit-tier` 要素を使います。ティアを挙げていない形式は
`read-only` で、完全な読み取りティアで開けなかったファイルも同じです。実際より少なく約束するのは構いませんが、
多く約束してはいけません。要素の `label` と `detail` 属性には自分の言葉を入れられます。

```html
<desk-edit-tier tier="lossless" format="CSV"></desk-edit-tier>   <!-- CSV · Lossless editing -->
```

`lossless` はバイトについての約束なので、`@endue-ai/app-sdk/testing` の二つのチェックで証明します。
フィクスチャには、その形式の難しいところを含めます: BOM、CRLF と混在した改行、末尾の改行なし、引用符と
エスケープ。

```ts
import { assertMinimalEdit, assertRoundTrip } from "@endue-ai/app-sdk/testing";

const model = assertRoundTrip(bytes, parse, serialize); // serialize(parse(bytes)) must be bytes
setCell(model, "B2", "Busan");                           // B2 held "Seoul"
assertMinimalEdit(bytes, serialize(model), { find: "Seoul", bytes: "Busan" });
```

`parse` は `Uint8Array` を受け取り、文字列は UTF-8 として扱われます。スパンは、ファイルのバイト単位の
`{ offset, length }`、またはそのバイト列がただ一度だけ現れる場所を示す `{ find }` です。`bytes` はそのスパンが
何になるべきかを示し、省略するとスパンは何になっても構いません。失敗すると、最初に異なるバイトとその行と列、
前後の 16 進とテキスト、スパンの外の変更を示します。チェックは何も import しないので、素の Node のテストからも
`packages/app-sdk/src/testing/round-trip.ts` をパスで import できます。

## アイテムとビュー

人が接続したアプリの中身は、ひとつの形のアイテムとしてデスクに届きます（`specs/item/v0`、ADR 0032）。
イベント、タスク、メッセージ、ノートなどが、どのソースからでも同じ形です。`ctx.data` は `data:read`
権限のもとでデスクのインデックスを読み、クエリに必要な最も狭いスコープを渡します。`ctx.views` は
`view:manage` のもとで、その人のビューを読み書きします。

```js
const { items } = await ctx.data.query({
  kinds: ["task"],
  where: [{ field: "due", op: "lt", value: "2026-10-31T00:00:00+09:00" }],
});
const stop = await ctx.data.subscribe({ kinds: ["task"] }, (changes) => redraw(changes));
await ctx.commands.run("desk.views.open", { id: "desk.today" });
```

ビューはコードではなくデータです（`specs/view/v0`）。組み込みの `desk.views` が `@endue-ai/ui` の要素
（`desk-list`、`desk-table`、`desk-agenda`、`desk-stat`、`desk-markdown`、`desk-card`）で描き、テンプレートは
時計を知っています（`{today}`、`{tomorrow}`）。アプリがこれらの要素を配信するようになれば、あなたのページも
インポートマップ（`"@endue-ai/ui": "/_desk/ui.js"`）で同じ要素を読み込めます。現在はランタイムのテスト
サーバーが配信しています。

### ユニバーサルビュー

ユニバーサルビュー（`specs/view/v0/universal.schema.json`、ADR 0087）は、ひとつの YAML 形式、つまりユニバーサル
データ形式を返す出所なら何からでもエントリーを受け取り、タイムライン、カレンダー、カンバン、リスト、テキスト、
チャット、エージェントの実行として表示します。ビューはデータとして持ち、`ctx.universal` で開きます。出所は
インラインのデータ、アプリのフォルダーのファイル（`asset`、権限は不要）、URL（`net:fetch`）、デスクのファイル
（`fs:read`）、ほかのアプリのコマンド、デスクのアイテムのどれでもよく、ビューは変わりません。

```js
const board = ctx.universal.open(document.getElementById("root"), {
  type: "kanban",
  types: ["kanban", "list", "timeline", "calendar"],
  source: { asset: "data/board.yaml" },
  map: { group: "column", start: "due" },
  move: { command: "example.board.move", args: { id: "{id}", to: "{move.to}" } },
});
```

描画するのは `@endue-ai/ui` の `<desk-universal-view>` です。`ctx.universal.load(source)` と
`ctx.universal.parse(text)` はドキュメントそのものを返します。自分のアプリがなくても、
`desk.universal.open` コマンドで開けます。いちばん小さな例は `examples/app-hello-universal` です。

ビューアプリ(`kind: view`)にはコードがなく、デスクはそのビューを、描くアプリの権限ではなくビューアプリ自身の
権限で描きます(ADR 0948)。ビューが読むものと実行するものを `permissions` に宣言してください。ソースが読む種類の
`data:read`、アクションが実行するコマンドの `cmd:invoke`、ファイルや URL のソースには `fs:read` か `net:fetch`
です。`examples/app-hello-view` は一覧に出すノートの `data:read` を宣言しています。

## アプリ間のドラッグ＆ドロップ

アプリは `ctx.dnd` で互いに *デスクデータ* をドラッグします（ADR 0119）。すべてのドラッグはデスクが仲介します。ドラッグ画像をすべてのフレームの上に描き、ポインターの下にあるフレームにドラッグを提示し、項目はドロップされたフレームにだけ渡します。

| 型 | 項目 |
| --- | --- |
| `desk/paths` | `{ paths: [{ path, kind? }] }`：絶対ブリッジパス。ソースが知っていれば `kind` は `file` か `folder` |
| `desk/text` | `{ text }` |
| `desk/uri` | `{ uri, title? }` |
| `desk/json` | `{ kind, value }`。`desk/json:<kind>` 型として提示されます（例：`desk/json:db/rows`） |
| `text/plain` | `{ text }`：ドラッグが提示しないときにデスクが加える代替テキスト |

```js
// ソース：ポインターが DRAG_THRESHOLD を超えて動いてから行がドラッグされるので、クリックはクリックのままです。
ctx.dnd.draggable(list, {
  item: (target) => {
    const row = target.closest("li");
    return row && { items: [{ type: "desk/paths", paths: [{ path: row.dataset.path, kind: "file" }] }] };
  },
});

// ターゲット：受け取る型を示すとその型だけを受け取り、実行した効果を返します。
ctx.dnd.onDrop(document, async (drop) => {
  for (const { path } of drop.paths ?? []) await open(path);
  return "link";
}, { accept: ["desk/paths", "text/plain"] });
```

* `startDrag({ items, effectAllowed, image })` は自分で扱うポインターからドラッグを始め、終わると `{ effect, to }` で解決します。
* ドラッグがターゲットの上にある間、ドロップ先の要素には CSS 用の `data-desk-drop="copy|move|link"` が付きます。
* `options.at(element)` がその要素を、`options.effect(over)` が効果を選びます。既定では Alt でコピー、Mod で移動、両方でリンクです。
* ドラッグのどの型も受け取らないフレームは、そのドラッグを知りません。
* OS からドラッグしたファイルは `os` からの `desk/paths` として届き、コピーとリンクが許可されます。

ドロップが渡すのはパスとデータであって、アクセス権ではありません。ドロップされたパスは自分の権限で `fs.read` を呼んで読み、権限が及ばなければ `perm.request` で求めてください。

テストには `createTestHost` の `host.dnd` を使います。

* `host.dnd.drop({ items, over })` はデスクと同じようにターゲットへ項目を提示し、効果で解決します。
* `host.dnd.release()` はアプリが始めたドラッグをそのアプリの上にドロップします。
* `host.dnd.drags` はアプリが始めたドラッグの一覧です。

## テスト

`@endue-ai/app-sdk/testing` を使うと、ブラウザーを使わずに、モックのブリッジを相手にアプリを実行できます。

```ts
import { defineUiApp } from "@endue-ai/app-sdk";
import { createTestHost } from "@endue-ai/app-sdk/testing";

const host = createTestHost({ appId: "example.my-app", handlers: { "perm.query": () => ({ grants: [] }) } });
await defineUiApp(myApp, host.transport);
await host.settle();
// host.calls, host.state, host.emit(event), host.upsert(item)
```

公開する前に、`endue app validate <folder>` が通る必要があります。CI は `apps/` と `examples/` 内のすべてのフォルダーに対してこれを実行します。

## ネイティブアプリ

ネイティブアプリ（種類 `native`）は、どの言語で書いてもよい自作のプログラムで、endue がそれ自身のプロセスとして起動します（ADR 0154）。好きな GPU API でウィンドウを描き、デスクと共有するテクスチャに収め、UI アプリと同じブリッジを呼び出します。デスクのコンポジターがほかのウィンドウと同じようにそのウィンドウを描き（ADR 0156）、`just example app-native-wgpu` がサンプルをビルドしてデスクで実行します。

```json
{
  "id": "example.my-native",
  "version": "0.1.0",
  "kind": "native",
  "native": {
    "binaries": {
      "macos-aarch64": "bin/macos-aarch64/my-native",
      "linux-x86_64": "bin/linux-x86_64/my-native"
    },
    "args": [],
    "graceMs": 2000
  },
  "permissions": [{ "permission": "ui:notify" }],
  "surfaces": [{ "id": "main", "title": "My native app", "placement": "center" }]
}
```

* `native.binaries` は、Rust の呼び方による `<os>-<arch>`（`macos-aarch64`、`linux-x86_64`、`windows-x86_64` など）ごとに、フォルダー内のプログラムを指定します。自分のプラットフォーム用のプログラムがないデスクはアプリを読み込まず、アプリ一覧にその理由を表示します。`entry` はありません。
* **起動。** ウィンドウが開くか目覚めると、デスクはアプリのフォルダーでプログラムを実行します。環境変数は、デスクが用意した 2 本の接続を示します。サーフェスプロトコル（`specs/surface/v0`）を話す `DESK_SURFACE_FD` と、`desk.sock` と同じ形式でブリッジを使う `DESK_BRIDGE_FD` です。macOS では、IOSurface の Mach 権限を送る先の `DESK_SURFACE_MACH_SERVICE` もあります。
* **フレーム。** デスクは論理ピクセルでのサイズとディスプレイの倍率を添えて `create` を送ります。アプリは `desk:hello` を返し、IOSurface（macOS）に描いて、変わった部分とともにフレームごとに `attach` し、デスクがそのフレームの `release` を送ってから次を描きます。`resize`、`show` と `hide`、`pace`、ポインターとキーは、ウィンドウ自身の座標で届きます。
* **フォーカス。** Tab は Web ページと同じようにアプリの中を移動します。Tab または Shift+Tab がそのウィンドウに届くと、デスクは `edge: first` または `last` を付けて `focus.enter` を送ります。Tab がアプリの最初または最後の部分を出るとき、アプリはその端を付けて `focus.leave` を送り、キーはデスクに戻ります。Rust では `native::focus::FocusOrder` が部分を Tab の順に保ち、`App::leave_focus` がそれを送ります。
* **ブリッジ。** どの呼び出しも、ほかのアプリと同じく、マニフェストの権限と利用者の許可で確かめられます。デスクはアプリが名乗る名前ではなく、自分が渡した接続でアプリを見分けます。
* **固まったとき、終了、スリープ。** 描画ループの中で、`desk:ping` のたびに `desk:pong` を返してください。5 秒間応答のないアプリには「応答なし」が表示され、「待つ」と「停止」を選べます。ウィンドウが生きている間にプロセスが終わると、それは終了扱いになり、ウィンドウがそれを知らせて一度だけ読み込み直します。`sleep`（ウィンドウがライブ予算から外れた）は、状態を残して（`desk:state`、または `ui.surface.state` への応答）終了するよう求めるもので、`wake` はプログラムを再び起動し、`desk:init` がその状態を返します。求められてから `graceMs` たっても終わらないプロセスは、デスクが強制終了します。
* **サンドボックスなし。** ネイティブアプリは利用者として、その人のファイルとネットワークにアクセスできる状態で動きます。確かめられるのはブリッジの呼び出しだけです。信頼できるネイティブアプリだけをインストールしてください。

Rust では、`native-wgpu` 機能を有効にした `desk-surface` が通信を引き受けます。`native::app::App` は接続し、デスクからのメッセージを受け取り（ping にも応え）、フレームを送ります。`native::bridge::Bridge::call` はブリッジを呼び出し、`native::iosurface::SharedTexture` は IOSurface を wgpu のテクスチャとして扱います。`examples/app-native-wgpu` は、wgpu のシーン、ひとつのブリッジ呼び出し（自分の設定の `settings.get`）、スリープをまたいで保たれる状態をそなえた完全なアプリです。ネイティブアプリのフレームは現在 macOS でデスクに届き、Linux（DMA-BUF）と Windows（D3D11 共有ハンドル）は追って対応します（#61）。

## テーマを作る

テーマは kind が `theme` のアプリです。デザインシステムの値と、その値が指すフォント・画像ファイルだけを持ち、コードを持たないため、権限を要求しません（ADR 0056、ADR 0057）。テンプレートか例から始めます。

```bash
pnpm --filter @endue-ai/create-app build                       # once
node packages/create-app/dist/create-app.js ../my-theme --kind theme
DESK_DEV_APPS=$PWD/../my-theme just dev
cargo run -p desk-cli -- theme apply local.my-theme
```

パッケージが公開されれば、これは `pnpm create @endue-ai/app my-theme --kind theme` になります。テンプレートには両方の scheme のすべての役割色、既定値のままのほかのレイヤー、それぞれが何を塗るかを説明する README が入っています。`examples/app-hello-theme` は、フォントとバックドロップをひとつずつ持つ最小のテーマです。テーマはインストールしても適用されません。適用中のテーマは設定 `desk.theme.active` が指し、テーマスタジオ（右上のパレットボタン、またはコマンドパレットの Themes）、`desk.theme.use`、`endue theme apply` で選びます。

スタジオでもテーマを作れます。「Tune a copy」（または `desk.theme.edit`）は選んだテーマのコピーで、「New theme」は endue のテーマでエディターを開きます。フォントやバックドロップの画像、紙も含め、すべてのレイヤーに操作部品があり（紙はその上に文字を載せた 1 ページとして見せ、「Use Ink's paper」でレイヤーを外します）、デスク全体が変わっていく下書きをそのまま映し、ゲートの補正はパレットの下に並び、Save で自分のテーマ（`local.<名前>`）として保存します。テーマをリポジトリに置き、テストし、公開するにはフォルダーを使います。

### theme ブロック

`app.json` は kind `theme` と `theme` ブロック（`specs/app/v0/theme.schema.json`）を持ち、`entry`、`permissions`、`surfaces`、`contributes`、`autoload` は持ちません。

```json
{
  "id": "example.dusk",
  "name": "Dusk",
  "version": "0.1.0",
  "kind": "theme",
  "theme": {
    "license": "Apache-2.0 AND OFL-1.1",
    "type": {
      "sans": "\"Space Grotesk\", system-ui, sans-serif",
      "fonts": [{ "family": "Space Grotesk", "src": "fonts/space-grotesk.woff2", "weight": "300 700" }]
    },
    "shape": { "radius": "round" },
    "dark": {
      "colors": { "background": "#1a1412", "text": "#f6ede6", "primary": "#ff9a62", "primaryForeground": "#2a1206" },
      "backdrop": { "gradient": ["#2e1c15", "#1a1412"], "glow": "rgba(255, 140, 80, 0.12)" }
    }
  }
}
```

`author`、`license`（テーマとそのファイルの SPDX ライセンス式）、`tags`、`preview`（ギャラリーのカードに使う最大 5 色）、`origin`（テーマを言い表した文と、出発点のテーマ）がテーマを説明します。`light` と `dark` はそれぞれひとつの scheme を持ちます。テーマにはどちらかが必要で、ないほうはデスク自身のテーマが代わりを務めます。

### レイヤーとプリセット

レイヤーは 7 つあり、どれにも既定値があるので、パレットだけでもテーマになります。

| レイヤー | キー | 値 |
| --- | --- | --- |
| パレット | `<scheme>.colors` | トークン名（camelCase）から CSS の色へ：`docs/design-system.md` の役割、シェルと Eris のトークン。省いた役割はデスクの値のまま |
| マテリアル | `<scheme>.material` | `opacity` 0.6–1、`blur` 0–24 px、`noise` 0–0.15、`border` 0–2 px、`shadow` none・soft・strong |
| タイポグラフィ | `type` | `sans` と `mono` のフォントスタック、`scale` 0.85–1.25、`tracking` −0.02–0.05 em、`fonts` |
| 形 | `shape` | `radius` none・subtle・soft・round、`density` compact・comfortable・spacious |
| モーション | `motion` | `personality` snappy・smooth・calm |
| バックドロップ | `<scheme>.backdrop` | `color`、`angle` の向きに描く 2–4 色の `gradient`、または `fit` が cover か tile の `image`。それに `glow` |
| 紙 | `<scheme>.paper` | 人の文書が載るページ（文書、スライド、シート、リーダー）：`surface`、`text`、`textMuted`、`border`。省くと両方の scheme で Ink の紙 |

`<scheme>.terminal.ansi` はターミナルの 16 色を、`<scheme>.contrast` はハイコントラストでのパレットの変更を決めます。角丸、密度、モーション、文字サイズの倍率、影はプリセットです。ランタイムが名前をトークンに変えるので（`docs/design-system.md` の「Choosing a theme」）、デスクがプリセットを調整し直してもテーマはそのまま動きます。数値には範囲があり、値に `url()` は入らないので、有効なテーマは常に使える状態に保たれます。

### ゲート

デスクは適用するすべてのテーマをゲート（`@endue-ai/ui/theme`）に通します。文字は地に対して 4.5:1、枠線と塗りは 3:1、ハイコントラストでは 7:1 と 4.5:1 に達する必要があります。足りない前景色は OKLCH の明度だけを、比率に届く分だけ動かし、地の色は変えません。`contrast` パレットがなければ、テーマのハイコントラストも同じ方法で自身の色から導かれます。ゲートが直すものがないよう、両方の scheme で色の組を確かめてください。

あとから加わった 2 つの役割にも、すべてのテーマが応えます。注意の状態（`statusAttention`、`statusAttentionSoft`、`statusAttentionText`）は人を待っている仕事を示します。失敗ではない独自の状態なので、`danger` とは離れた色相にしてください。その文字はカード、ページ、自身の淡い面の上で 4.5:1 に達します。紙は、テーマが自分の紙を意図するのでなければ Ink のものです。自分の紙にするなら scheme ごとに `paper` を設定し、デスクが暗くなっても文書が紙のままでいるよう、ふつうは両方の scheme で同じにして、`text` と `textMuted` を `surface` の上で 4.5:1 にします。内蔵テーマのうち Paper & Ink と Amber CRT は自分の紙を持ち、ほかは Ink の紙を使います。

### アセットと上限

フォントは `.woff2`、画像は `.png`、`.jpg`、`.webp` のファイルで（スクリプトを含みうる SVG は使えません）、フォルダーの中に置き、1 ファイル 2 MiB、合計 8 MiB までです。フォントのライセンスは `license` に書き、ライセンスファイルをそばに置きます。組み込みテーマは `fonts/OFL.txt` と、配布元とチェックサムを記した `fonts/SOURCE.md` を置いています。デスクはテーマのフォントをシェルとすべてのアプリフレームに `FontFace` として読み込み、バックドロップはシェルだけが描きます。

### テーマのテスト

```bash
cargo run -p desk-cli -- app validate ../my-theme
cargo run -p desk-cli -- app test ../my-theme
```

`endue app validate` はブロックをスキーマと、ファイルを上限と照らし合わせます。`endue app test` はテンプレートの `tests/theme.test.ts` を SDK のテストホスト上の vitest で実行します。このテストは、デスクがテーマを適用する前と同じく、両方の scheme を `compileTheme` でコンパイルして endue のパレットの上で `gate` にかけ、ゲートが直すものがあればそのすべてを示して失敗します。

### `.desk-theme` で共有する

```bash
cargo run -p desk-cli -- theme export local.my-theme     # local.my-theme.desk-theme in Downloads
cargo run -p desk-cli -- theme import ~/Downloads/dusk.desk-theme
```

`.desk-theme` はひとつの JSON ファイルです。`format` は `desk-theme/1`、`manifest` はテーマの `app.json`、`files` はブロックが指すファイルの base64 で、16 MiB までです（ADR 0058）。読み込むとテーマアプリとして検査され、利用者のテーマフォルダーにインストールされます。id が `local.` と `market.` の外にあれば `local.<名前>` になります。`endue theme list` で一覧でき、`endue theme remove` で削除できます。スタジオの Export と Import も同じことを行い、スタジオにドロップした `.desk-theme` も受け付けます。

### マーケット

スタジオの Market タブは、設定 `desk.theme.markets` が各インデックスの https URL で挙げるマーケットのテーマを一覧します（ADR 0060）。既定はこのリポジトリの `main` にある `market/themes/index.json` で、`https://raw.githubusercontent.com/endue-ai/endue/main/market/themes/index.json` から読みます。ほかのマーケットのインデックスは `init.yaml` でその後ろに加えます。ふたつのマーケットが同じ id を載せていれば、先のマーケットが優先されます。

```yaml
settings:
  desk.theme.markets:
    - https://raw.githubusercontent.com/endue-ai/endue/main/market/themes/index.json
    - https://themes.example.com/index.json
```

カードにはテーマのプレビュー色、名前、作者、ライセンスと、このデスクでの状態（Available、Installed、Update available、Edited）が表示されます。Preview は `.desk-theme` をダウンロードして sha256 を確かめ、インストールせずにデスク全体に表示します。Install は URL と sha256 を渡す `theme.import` で、`market.` 以下の id のまま取り込み、Apply でそのテーマが使われます。アップデートが置き換えるのは、あなたが手を加えていないマーケットのテーマだけです。手を加えたテーマはあなたのものとして残ります。

テーマをこのマーケットに載せるには、バンドルを添付した issue を作成します（手順 1）。チームがバンドルとインデックスの項目を `market/themes/` に加えます（手順 2 と 3）。

1. テーマをエクスポートします（`endue theme export <id> <file>`、またはスタジオの Export）。id は `market.` 以下にし、バージョン、`theme.author`、`theme.license`（フォントと画像も含む SPDX 式）を付けます。
2. ファイルを `market/themes/` に `<name>.desk-theme` として置き、`index.json`（`specs/app/v0/theme-index.schema.json`）に項目を加えます。`id`、`name`、`version`、`description`、`author`、`license`、`tags`、最大 5 色の `preview`、`url`（ファイル名）、`sha256`、`size` です。
3. `node scripts/theme-market.mjs` を実行します。`just check` に含まれるこのマーケットチェッカーは、ハッシュやサイズの不一致、ライセンスの欠落、重複した id、正しいテーマアプリでないバンドルを拒否します。マーケットのテーマはすべて、テストが両方の scheme でゲートにかけます。

アップデートは新しいバージョンと、その新しいバンドル、sha256、サイズです。同じ手順が `market/themes/README.md` にもあります。
