> 本文为中文译文，内容以[英文原版](../../../apps/authoring.md)为准。

# 编写 endue 应用

endue 应用就是一个目录。内置功能使用完全相同的格式，因此 endue 自身能在屏幕上做的任何事，你的应用也都能做到。本文先介绍应用的种类及其模板，再详细介绍 UI 应用，然后是原生应用，最后介绍主题；工具（MCP）应用将在之后推出。

## 更新社区应用

保留清单中的 ID，以便沿用原有设置、授权和已保存的项目。将清单命名为 `app.json`，用 `endue app validate <folder>` 验证。将 UI 的导入改为 `@endue-ai/app-sdk`，并让导入映射指向 `/_desk/app-sdk.js`。对照 `specs/bridge` 检查桥接调用和权限声明。使用 `specs/wit` 中的 world 重新构建 Wasm 组件，运行 `endue app test <folder>`，然后发布新版本。桌面会在首次启动时转换自身管理的记录。由于各界面的浏览器源会改变，如果应用将用户数据直接保存在 `localStorage` 或 IndexedDB 中，请在旧版提供导出功能，并在新版提供导入功能。

## 从模板开始

`create-app` 会生成一个某种类型的应用目录，它能通过 `endue app validate`，并带有一个测试（包发布后可使用 `pnpm create @endue-ai/app`）：

```bash
pnpm --filter @endue-ai/create-app build
node packages/create-app/dist/create-app.js ../my-app --kind ui
cargo run -p desk-cli -- app validate ../my-app
cargo run -p desk-cli -- app test ../my-app
```

| 种类 | 是什么 | 示例 |
| --- | --- | --- |
| `ui` | 沙箱框架中的页面，基于 SDK（本文其余部分） | `examples/app-hello-ui` |
| `logic` | 用 Rust 编写的 `desk:host` world 的 Wasm 组件（ADR 0019） | `examples/app-hello-wasm` |
| `connector` | 导入条目的 `desk:connector` world 的 Wasm 组件（ADR 0034） | `examples/app-hello-connector` |
| `view` | 以数据表示的视图：显示什么、来自哪些来源；没有代码（ADR 0032） | `examples/app-hello-view` |
| `policy` | 以数据表示的命令、按键和其他贡献；没有代码（ADR 0017） | `apps/` 中的 `desk.*` 策略 |
| `theme` | 设计系统的取值，以及它们引用的字体和图片；没有代码（见“制作主题”，ADR 0056） | `examples/app-hello-theme` |

Rust 类型的应用用该语言自己的命令构建：在目录中针对 `wasm32-wasip2` 目标运行 `cargo build --release`（首次需执行一次 `rustup target add wasm32-wasip2`）。组件会生成在 `app.json` 的 `entry` 所指的位置。

如果想在开发应用的同时在 endue 上看到它，请将你的目录作为开发应用来运行 endue：

```bash
DESK_DEV_APPS=$PWD/../my-app just dev
```

保存目录中的任意文件后，只有你的应用会在一秒内重新加载。endue 的其余部分以及应用的状态都保持原样。endue 启动时为空或已损坏的目录，在文件到达或被修复后也会立即出现，无需重启。

### 用 `endue app test` 测试

`endue app test <folder>` 会像 `validate` 一样检查目录，然后在与其种类相符的宿主上运行 `tests/`：

- `ui`、`view`、`policy`、`theme` 以及其他不含 Wasm 的种类：在 jsdom 页面中，用 SDK 测试宿主（`@endue-ai/app-sdk/testing`，见下文“测试”）上的 vitest 运行 `tests/*.test.js` 或 `*.test.ts`。按名称导入 SDK，并像模板那样让被测试的代码不导入 SDK（`ui/app.js`，由 `ui/main.js` 调用 `defineUiApp(app)`）。
- `logic` 和 Wasm `connector`：使用构建好的组件，在脚本化的 desk，即 `desk-app-host` 测试工具上运行每个 `tests/<name>.test.json`：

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

`steps` 是 desk 所做的事：逻辑应用有 `start`、`command`（`id`、`args`）和 `event`（`name`、`data`），连接器有 `connect`（`instance`、`settings`）和 `sync`（`instance`）。应用发出的每个导入调用都会记录为一个桥接调用 `{ method, params }`（`fs.read { path }`、`cmd.answer { invocationId, result }`），并由 `answers` 中第一个 `method` 相同、且调用包含其 `params` 的条目应答：返回 `result`，或返回 `error`（`{ "code": "not_found", "message": "…" }`）。没有条目应答的调用会得到空应答：无内容、`null`、`[]` 或新的 id；`store.get` 返回应用存入的值；文件和网络返回 `not_found` 和 `unsupported`。`expect.calls` 中的调用必须按该顺序发生过，连接器的 `expect.items` 必须在其同步带来的条目之中；只要包含所写的内容即视为匹配。失败时会指出期望的内容，并列出实际发生的内容。

## 目录

| 路径 | 是否必需 | 用途 |
| --- | --- | --- |
| `app.json` | 是 | 清单：id、version、kind、entry、permissions、surfaces |
| `ui/index.html` | 是（即 `entry`） | endue 加载到沙箱框架中的页面 |
| `ui/*.js`、`ui/*.css` | 否 | 你的代码和样式，相对于入口加载 |
| `README.md` | 建议 | 应用的作用、申请哪些权限以及原因 |

清单遵循 `specs/app/v0/app.schema.json`：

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

id 使用小写的反向域名格式（`example.my-app`）。入口须位于目录之内。

## SDK

在入口页面中通过 import map 导入 SDK；endue 在 `/_desk/app-sdk.js` 提供它：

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

`bridge.call(method, params)` 用于调用核心。在同一个 tick 内发出的调用会合并成一条消息发送。被拒绝的调用会以 `BridgeCallError` 被 reject，其 `code` 例如为 `permission_denied`。

一段时间内没有人看到的表面（被其他窗口挡住或在屏幕之外）可能会被卸载以节省内存，再次显示时会重新加载（ADR 0070）。要恢复原样，请登记需要保留的内容：`surface.onUnload(() => ({ open, caret, scroll }))` 会以不超过 64 KiB 的 JSON 回应 endue 的 `ui.surface.state`，重新加载的页面可以在 `surface.restored` 中取回它。没有提供者时会以初始状态恢复；上面的 `state` 仍会恢复。

SDK 从加载那一刻起就自行回应 endue 的 ping（`desk:ping`），所以等待一次慢调用永远不会被当成卡死。5 秒内没有回应的框架，其窗口会显示“未响应”以及“等待”和“停止”，“重新加载”会带着它最后的 `state` 把它恢复（#39）。

### 表面的源

每个表面都在自己的源上加载，这样按站点隔离的引擎就能让每个窗口各占一个进程：macOS 和 Linux 上是 `desk-app-surface://<surface>.<label>/<id>/<path>`，Windows 上是 `http://desk-app-surface.<surface>.<label>.localhost/<id>/<path>`。`<surface>` 是表面的 `id`（未声明时为 `main`）；`<label>` 是把应用 id 中的每个 `-` 写成两个、再把每个 `.` 写成一个 `-` 得到的结果，因此 `example.my-app` 变为 `example-my--app`。路径仍保留 `/<id>/`，所以相对 URL、`import.meta.url`、导入映射中的 `/_desk/` 路径和 `fs.url` 的 URL 都照旧解析。在你的源上请求其他应用 id 下的路径会得到 403，库（ADR 0049）和清单 `imports` 中列出的应用（`"imports": ["endue.eris"]`）除外，这些代码随后以你的应用身份运行。请用相对路径构造 URL，不要从源拼接。

### 用桌面的语言显示文字

桌面说英语、韩语、日语、简体中文、法语和德语,用哪一种由 `desk.language` 设置决定(默认的 `system` 跟随电脑的语言)。把你的文字作为
消息目录随应用发布(ADR 0250,[做法](../../apps.md)):在清单指定的文件夹(`"messages": "messages"`)里每种语言放一个 JSON 文件,
`en.json` 必不可少。目录把消息 ID(`greeting.hello`)映射到文本,或映射到由 `count` 参数选择的复数形式
(`{ "one": "{count} file", "other": "{count} files" }`)。`{name}` 由同名参数填入。在页面里,
`ctx.messages.t("greeting.hello", { name })` 先读桌面的语言,再读英语,最后是 ID 本身。
`ctx.messages.language()` 给出语言,`ctx.messages.onChange` 在每次变化时通知你,以便重新绘制文字。
`defineUiApp` 在目录就绪后才挂载。格式见 `specs/app/v0/messages.schema.json`。

## 应用的窗口如何打开

将界面的位置设为 `center` 或 `floating` 后，它可以在桌面画布上的窗口或独立的操作系统窗口中打开
（ADR 0205）。两种方式使用同一个页面和相同的 API 调用。在界面的 `window` 块中设置打开方式（ADR 0226）。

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

| 提示 | 含义 |
| --- | --- |
| `size` | 窗口第一次打开时页面的大小（CSS 像素）；在画布上，桌面的标题栏和边框另加在外面。之后窗口打开在用户上次放置的位置 |
| `minSize` | 用户能把页面缩到的最小大小，至少 240 × 160 |
| `resizable` | `false`：窗口没有可拖动的边，保持打开时的大小 |
| `opens` | `canvas`（默认）：在桌面上。`out`：在一次会话中窗口第一次显示时，打开在自己的操作系统窗口里 |

这些只是提示。配置文件或会话保存的位置，以及用户自己的排布（填充、吸附、平铺），无论提示怎么说都会决定
画布上窗口的大小；分成多个窗格的窗口则跟随它的窗格。用户可以把任何窗口移出去再移回来（面板里的
“Pop out window”，Window > Move to endue（v0.3.0 中为 Move to Desk））。`DESK_APP_WINDOWS` 在一次运行中覆盖清单：`off` 让所有窗口留在
画布上，`on` 让所有应用打开在外面，应用 ID 列表则让这些应用打开在外面。`examples/app-hello-window`
用各一条命令演示两种方式。

移出或移回会重新加载你的页面，和唤醒时一样：`state` 会回来，`surface.onUnload` 保存的内容也会回来。
在画布之外有三点不同：

* 拖放（`ctx.dnd`）不会越过操作系统窗口的边缘。页面内的拖放和来自操作系统的文件与在画布上一样落下；
  在窗口外松开的拖放以效果 `none` 结束，从画布开始的拖放到不了操作系统窗口。
* 桌面向用户提出的询问显示在桌面的窗口里，而不是你的窗口里。`desk.palette.pick` 会把桌面带到前面，
  答案回到你的页面；权限请求在桌面中等待答复。
* Web 视图（`web.*`）只显示在桌面里：窗口移出去时它就结束。

`desk.files.*` 和 `desk.buffers.*` 与在画布上一样工作：在你的打开器里打开的文件，或被显示的缓冲区，
会到达操作系统窗口所在的位置，并让它成为正在使用的窗口。

任何带窗口的应用都可以调用 `desk.apps.open` 并传入 `{ app: ctx.appId, another: true }` 打开新窗口。
应用需要对该命令的 `cmd:invoke` 权限。传入 `{ app: ctx.appId, count: 10 }` 可打开十个窗口，返回值的 `windows` 字段列出它们的 ID。
每个窗口都是独立的页面，和文件打开器的窗口一样
（见贡献项里的 `per-file`）：它以你的应用身份调用，保留自己的 `state`，在 `ctx.instance` 里读到自己的
名字，并单独关闭。重启之后，桌面会在原来的位置以相同的名字重新打开当时开着的窗口。它们共用应用的存储：
某个窗口显示的内容请保存在它自己的键下。

## 权限

你的框架运行在只允许脚本的沙箱中：不能访问 endue 的页面，不能进行顶层导航，不能使用表单或弹出窗口，也不能自行建立网络连接。每项能力都要经过桥接层，除 `perm.*` 之外的每次桥接调用都携带它所需的权限范围（`params.scope`）。只有当用户授予了覆盖该范围的权限时，核心才会响应。

1. 在 `app.json` 的 `permissions` 中声明所有可能申请的内容。
2. 在需要的那一刻再申请：`bridge.call("perm.request", { permission, reason })`。
3. 每次调用都传入相应的范围，并尽可能缩小。

词汇表（`fs:read`、`fs:write`、`proc:spawn`、`net:fetch`、`audio:capture`、`ui:surface`、`ui:notify`、`app:manage`、`brain:converse`、`cmd:invoke`、`cmd:advise`、`settings:read`、`log:read`、`events:subscribe`、`perm:manage`、`data:read`、`connector:manage`、`view:manage`）见 `specs/app/v0/README.md`。

## 自己的进程和自己的源

目前所有应用的框架共用 endue 的一个页面和一个进程。endue 正在迁移到 Chromium，在那里每个表面都运行在自己的进程中（ADR 0140）。应用代码无需任何改动：清单、导入映射、`@endue-ai/app-sdk`、桥接层和 CSP 都保持本页所述的样子。

* 每个表面在 `desk-app-surface` 协议上都有自己的源：按表面划分，而不是按应用。请用相对 URL 加载自己的文件，不要写死主机名；需要保留的内容放在 `state` 或 `store.*` 中，而不是 `localStorage` 或 IndexedDB，因为同一应用的两个窗口并不共享它们。
* 应用中的死循环、内存泄漏或崩溃只影响它自己的窗口。一段时间不在视野中的窗口可能会休眠，醒来时带回 `surface.onUnload` 保留的内容（ADR 0142）。
* 引擎换成 Chromium 后，WebGPU（`navigator.gpu`）在所有操作系统上都可用。目前 Linux 上的 WebKitGTK 没有 WebGPU，macOS 需要 26 版，所以请先检测，并准备回退方案。
* Worker、WebAssembly 以及对 `fs.url` URL 带 `Range` 的 `fetch` 照常工作（ADR 0048）。

## 贡献项

应用可以在 `app.json` 的 `contributes` 中，不写代码就为桌面的默认策略添加内容（ADR 0017）：命令面板
列出、按键运行的命令，按键绑定，显示规则，它能打开的文件，主题，带默认值的设置，以及配置档。命令、设置和
主题的 ID 以应用 ID 开头。

```json
"contributes": {
  "commands": [{ "id": "example.my-app.new", "title": "New note" }],
  "keys": [{ "key": "Mod+Shift+N", "command": "example.my-app.new" }],
  "display": [{ "match": { "app": "example.my-app" }, "area": "right", "size": { "pixels": 360 } }],
  "files": [{ "pattern": "*.md", "app": "example.my-app" }],
  "settings": { "example.my-app.folder": { "kind": "string", "default": "~/notes" } }
}
```

用 `ctx.commands.on` 回答自己的命令，用 `ctx.commands.run` 运行桌面上的任何命令。两者都经过核心的命令
注册表（`cmd.*`）；运行不是自己提供的命令，需要覆盖其 ID 的 `cmd:invoke` 权限，例如
`{ "permission": "cmd:invoke", "ids": ["desk.theme.*"] }`：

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

打开文件的应用回答 `desk.files.visit`、`desk.files.save` 和 `desk.files.revert`，并用
`desk.buffers.update { id, modified: true }` 标记未保存的修改。主题以 `--desk-*` CSS 属性和 `ctx.theme`
传到你的框架。在框架里按下的组合键会传到桌面的按键映射，除非你调用了 `preventDefault()`。默认策略及其各自
决定的内容见 `apps/README.md`。

命令，或者用来打开你的应用的文件，可能在应用读完自己保存的内容之前就到达；这时保存列表，会把原来保存的列表
覆盖掉。用 SDK 的 `untilRead` 注册这类处理函数，它们就会等到读完再运行：先写
`const { commands, read } = untilRead(ctx.commands)`，再写 `await read(() => loadMyNotes())`。

一次只显示一个文件的打开器，可以让每个文件在自己的窗口中打开：给它的第一个界面加上
`"instances": "per-file"`（ADR 0212）。桌面会为用户打开的每个文件开一个窗口，每个窗口都是
`<surface>--<n>.<label>` 上独立的页面，并且只把该文件的 `desk.files.visit`、`desk.files.revert` 和
`desk.buffers.show` 发给它。打开一个已打开的文件会把它的窗口带到前面；你的页面自己打开的文件
（`desk.files.open`）留在该页面的窗口里。`ctx.instance` 是窗口的名字：`<app id>@<n>`，第一个窗口则是
应用 ID。每个窗口都以你的应用身份调用，使用它的授权、设置和命令，并保留自己的 `state`。设置
`desk.files.window: shared` 会让所有文件共用一个窗口。

## 供代理使用的命令

endue AI 的代理或本地大脑，通过人所运行的同一套命令操作桌面（ADR 0088）。给命令标上 `agent`，并写明它做什么、
接收什么、返回什么：核心会用 `args` 检查每次调用的参数，在 `cmd.tools` 中列出该命令，并在桌面的大脑轮次中
把它作为以其 ID 命名的工具（`example_my-app_notes`）提供出去：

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

`readOnly` 表示该命令只返回数据，不改变人所保有的任何东西。命令以你的应用的权限运行，而不是代理的权限，
所以凡是运行程序、发送、删除或发布的命令，都要标上 `irreversible`：这样代理的调用会先展示参数，再等待人的
批准。用 `risk` 说明它的风险：留在桌面上且你的应用能撤回的更改是 `local`，其余是 `send`、`destructive`
或 `runs`。在默认级别下，Eris 不询问就运行 `local` 命令，而没有 `risk` 的命令总是等待批准（ADR 0464）。不要把人从命令面板直接运行时会缺少的参数设为必需，改在处理函数中检查。运行时注册的命令可通过
`cmd.register` 使用相同的字段（`description`、`argsSchema`、`resultSchema`、`agent`、`readOnly`），
`ctx.commands.tools()` 会列出你的权限覆盖到的代理命令。内置的 git、terminal、docker、calendar 和
database 应用就是示例。

标上 `agent` 的命令，代理无需询问人即可运行，因为安装你的应用就是人对它所提供内容的同意（ADR 0268）。没有
标上的命令在代理运行之前会询问人，而声明了 `perm:manage` 的应用，其任何命令都不会由代理运行（ADR 0367）。处理
函数的第二个参数是调用者 `{ invocationId, caller }`；代理的调用者以 `agent:` 或 `mcp:` 开头，所以命令可以拒绝
代理去做只有人才能做的事。

## 编辑文件：编辑层级

打开文件的应用先读、后编辑（ADR 0045）。一旦开始编辑，它打开的每种格式除了读取层级，还有一个编辑层级，
三者取一（ADR 0071）：

| 编辑层级 | 承诺什么 | 保存时 |
| --- | --- | --- |
| `lossless` | 保存未修改的文件得到相同的字节，编辑只改变必须改变的字节 | 覆盖文件 |
| `text` | 内容会保留，格式（注释、空白、键的顺序）可能不会 | 每个文件第一次保存时询问："Save as copy"（默认）或 "Overwrite" |
| `read-only` | 什么也不保存 | 拒绝 `desk.files.save` |

在 README（列出各格式及其读取层级和编辑层级的表格）中，以及在第一次编辑之前的界面上，说明每种格式的层级；
界面上用 `@endue-ai/ui` 的 `desk-edit-tier` 元素。没有说明层级的格式是 `read-only`，未能以完整读取层级
打开的文件也是。可以少承诺，不能多承诺。元素的 `label` 和 `detail` 属性可以换成你自己的文字。

```html
<desk-edit-tier tier="lossless" format="CSV"></desk-edit-tier>   <!-- CSV · Lossless editing -->
```

`lossless` 是关于字节的承诺，所以要用 `@endue-ai/app-sdk/testing` 中的两个检查来证明，测试夹具要包含
该格式的各种边角情况：BOM、CRLF 和混合换行、没有末尾换行、引号和转义。

```ts
import { assertMinimalEdit, assertRoundTrip } from "@endue-ai/app-sdk/testing";

const model = assertRoundTrip(bytes, parse, serialize); // serialize(parse(bytes)) must be bytes
setCell(model, "B2", "Busan");                           // B2 held "Seoul"
assertMinimalEdit(bytes, serialize(model), { find: "Seoul", bytes: "Busan" });
```

`parse` 收到的是 `Uint8Array`；字符串按 UTF-8 处理。片段是文件中以字节计的 `{ offset, length }`，或者
`{ find }`，即这些字节唯一出现的位置；`bytes` 说明它必须变成什么，省略时片段可以变成任何内容。失败时会
指出第一个不同的字节及其行和列、周围的十六进制和文本，以及片段之外的改动。这些检查不导入任何东西，所以普通的
Node 测试也可以按路径导入 `packages/app-sdk/src/testing/round-trip.ts`。

## 条目与视图

人们连接的应用中的内容，以同一种形状的条目进入桌面（`specs/item/v0`，ADR 0032）：事件、任务、消息、笔记等，
无论来自哪个来源都一样。`ctx.data` 在 `data:read` 权限下读取桌面的索引，并传入查询所需的最窄范围；
`ctx.views` 在 `view:manage` 下读取和保存用户的视图：

```js
const { items } = await ctx.data.query({
  kinds: ["task"],
  where: [{ field: "due", op: "lt", value: "2026-10-31T00:00:00+09:00" }],
});
const stop = await ctx.data.subscribe({ kinds: ["task"] }, (changes) => redraw(changes));
await ctx.commands.run("desk.views.open", { id: "desk.today" });
```

视图是数据，而不是代码（`specs/view/v0`）：内置的 `desk.views` 用 `@endue-ai/ui` 的元素（`desk-list`、
`desk-table`、`desk-agenda`、`desk-stat`、`desk-markdown`、`desk-card`）绘制它，模板知道时钟（`{today}`、
`{tomorrow}`）。等应用开始提供这些元素后，你的页面也可以通过导入映射（`"@endue-ai/ui": "/_desk/ui.js"`）
引入同样的元素；目前由运行时的测试服务器提供。

### 通用视图

通用视图（`specs/view/v0/universal.schema.json`，ADR 0087）把任何提供同一种 YAML 格式（即通用数据格式）的来源中的
条目，显示为时间线、日历、看板、列表、文本、聊天或智能体的运行过程。视图以数据保存，用 `ctx.universal` 打开。
来源可以是内联数据、应用文件夹中的文件（`asset`，无需权限）、URL（`net:fetch`）、桌面上的文件（`fs:read`）、
其他应用的命令或桌面的条目，视图本身不变：

```js
const board = ctx.universal.open(document.getElementById("root"), {
  type: "kanban",
  types: ["kanban", "list", "timeline", "calendar"],
  source: { asset: "data/board.yaml" },
  map: { group: "column", start: "due" },
  move: { command: "example.board.move", args: { id: "{id}", to: "{move.to}" } },
});
```

绘制它的是 `@endue-ai/ui` 的 `<desk-universal-view>`；`ctx.universal.load(source)` 和
`ctx.universal.parse(text)` 返回文档本身。即使没有自己的应用，也可以用 `desk.universal.open` 命令打开。
最小的示例是 `examples/app-hello-universal`。

视图应用(`kind: view`)没有代码,桌面用视图应用自己的权限绘制它的视图,而不是用绘制它们的应用的权限
(ADR 0948)。在 `permissions` 中声明视图读取和运行的内容:来源读取的种类的 `data:read`,操作运行的命令的
`cmd:invoke`,文件或 URL 来源的 `fs:read` 或 `net:fetch`。`examples/app-hello-view` 声明了它列出的笔记的
`data:read`。

## 应用之间的拖放

应用通过 `ctx.dnd` 互相拖动*桌面数据*（ADR 0119）。每次拖动都由桌面居中代理：它在所有框架之上绘制拖动图像，把拖动提供给指针下方的框架，并且只把项目交给它落下的那个框架。

| 类型 | 项目 |
| --- | --- |
| `desk/paths` | `{ paths: [{ path, kind? }] }`：绝对桥接路径；来源知道时 `kind` 为 `file` 或 `folder` |
| `desk/text` | `{ text }` |
| `desk/uri` | `{ uri, title? }` |
| `desk/json` | `{ kind, value }`，以 `desk/json:<kind>` 类型提供，例如 `desk/json:db/rows` |
| `text/plain` | `{ text }`：拖动未提供时由桌面补上的后备文本 |

```js
// 来源：指针移动超过 DRAG_THRESHOLD 后行才开始拖动，所以单击仍是单击。
ctx.dnd.draggable(list, {
  item: (target) => {
    const row = target.closest("li");
    return row && { items: [{ type: "desk/paths", paths: [{ path: row.dataset.path, kind: "file" }] }] };
  },
});

// 目标：声明它接受的类型后只会收到这些类型，并用执行的效果作答。
ctx.dnd.onDrop(document, async (drop) => {
  for (const { path } of drop.paths ?? []) await open(path);
  return "link";
}, { accept: ["desk/paths", "text/plain"] });
```

* `startDrag({ items, effectAllowed, image })` 从你自己处理的指针开始拖动，结束时以 `{ effect, to }` 兑现。
* 拖动悬停在目标上时，将要落下的元素带有供 CSS 使用的 `data-desk-drop="copy|move|link"`。
* `options.at(element)` 选择该元素，`options.effect(over)` 选择效果；默认 Alt 复制、Mod 移动、两者同时按为链接。
* 不接受拖动中任何类型的框架永远不会得知这次拖动。
* 从操作系统拖来的文件以来自 `os` 的 `desk/paths` 到达，允许复制和链接。

放下交出的是路径和数据，而不是访问权限。请在你自己的授权下用 `fs.read` 读取放下的路径，授权不覆盖时用 `perm.request` 请求。

测试时使用 `createTestHost` 的 `host.dnd`：

* `host.dnd.drop({ items, over })` 像桌面一样把项目提供给你的目标，并以效果兑现。
* `host.dnd.release()` 把你自己的拖动放回你身上。
* `host.dnd.drags` 列出你开始的拖动。

## 测试

`@endue-ai/app-sdk/testing` 无需浏览器即可运行你的应用，并以模拟的桥接层作为对端：

```ts
import { defineUiApp } from "@endue-ai/app-sdk";
import { createTestHost } from "@endue-ai/app-sdk/testing";

const host = createTestHost({ appId: "example.my-app", handlers: { "perm.query": () => ({ grants: [] }) } });
await defineUiApp(myApp, host.transport);
await host.settle();
// host.calls, host.state, host.emit(event), host.upsert(item)
```

发布之前，必须通过 `endue app validate <folder>`；CI 会对 `apps/` 和 `examples/` 中的每个目录运行该命令。

## 原生应用

原生应用（类型 `native`）是你自己用任意语言编写的程序，由 endue 作为独立进程启动（ADR 0154）。它用你选择的 GPU API 绘制窗口，画进与桌面共享的纹理，并调用与 UI 应用相同的桥接。桌面的合成器像绘制其他窗口一样绘制它的窗口（ADR 0156）；`just example app-native-wgpu` 会构建示例并在桌面中运行。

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

* `native.binaries` 按 Rust 的命名方式为每个 `<os>-<arch>`（`macos-aarch64`、`linux-x86_64`、`windows-x86_64` 等）指定文件夹内的程序。没有本平台程序的桌面不会加载该应用，并在应用列表中说明原因。原生应用没有 `entry`。
* **启动。** 窗口打开或唤醒时，桌面在应用文件夹中运行该程序。环境变量指明桌面为它建立的两条连接：用于表面协议（`specs/surface/v0`）的 `DESK_SURFACE_FD`，以及按 `desk.sock` 的线路格式使用桥接的 `DESK_BRIDGE_FD`；在 macOS 上还有 `DESK_SURFACE_MACH_SERVICE`，IOSurface 的 Mach 权限发往这里。
* **帧。** 桌面发送 `create`，带有逻辑像素尺寸和显示器缩放比例。应用回复 `desk:hello`，画进 IOSurface（macOS），每一帧连同变化区域一起 `attach`，并在桌面发来该帧的 `release` 之后再画下一帧。`resize`、`show` 与 `hide`、`pace`、指针和按键都以窗口自身的坐标到达。
* **焦点。** Tab 在应用中的移动方式与网页相同。当 Tab 或 Shift+Tab 到达它的窗口时，桌面发送带有 `edge: first` 或 `last` 的 `focus.enter`。当 Tab 离开应用的第一个或最后一个部分时，应用发送带有该边的 `focus.leave`，按键回到桌面。在 Rust 中，`native::focus::FocusOrder` 按 Tab 顺序保存各部分，`App::leave_focus` 负责发送。
* **桥接。** 每次调用都和任何应用一样，按清单中的权限和用户的授权进行检查。桌面通过它交给应用的连接识别应用，而不是凭应用自己的说法。
* **卡住、退出与休眠。** 在绘制循环中对每个 `desk:ping` 回复 `desk:pong`：5 秒没有回应的应用会显示“未响应”，并提供“等待”和“停止”。窗口仍在活动时进程结束即视为退出：窗口会说明情况并重新加载一次。`sleep`（窗口离开活动预算）要求它保存状态（`desk:state`，或对 `ui.surface.state` 的回复）后退出；`wake` 会重新启动程序，`desk:init` 会把状态交还。被要求退出后过了 `graceMs` 仍未结束的进程会被桌面强制结束。
* **没有沙箱。** 原生应用以用户的身份运行，可以访问用户的文件和网络；受检查的只有它的桥接调用。只安装你信任的原生应用。

在 Rust 中，启用 `native-wgpu` 特性的 `desk-surface` 会替你处理通信：`native::app::App` 负责连接、接收桌面的消息（并回应其 ping）以及发送帧，`native::bridge::Bridge::call` 调用桥接，`native::iosurface::SharedTexture` 把 IOSurface 作为 wgpu 纹理使用。`examples/app-native-wgpu` 是一个完整的应用：一个 wgpu 场景、一次桥接调用（读取自身设置的 `settings.get`），以及跨休眠保留的状态。目前原生应用的帧在 macOS 上送达桌面；Linux（DMA-BUF）和 Windows（D3D11 共享句柄）随后支持（#61）。

## 制作主题

主题是 kind 为 `theme` 的应用：只有设计系统的取值以及这些取值引用的字体和图片文件，没有代码，因此不申请任何权限（ADR 0056、ADR 0057）。从模板或示例开始：

```bash
pnpm --filter @endue-ai/create-app build                       # once
node packages/create-app/dist/create-app.js ../my-theme --kind theme
DESK_DEV_APPS=$PWD/../my-theme just dev
cargo run -p desk-cli -- theme apply local.my-theme
```

包发布之后，这一步就是 `pnpm create @endue-ai/app my-theme --kind theme`。模板包含两种 scheme 下的全部角色颜色、保持默认值的其余各层，以及说明每个值涂在哪里的 README；`examples/app-hello-theme` 是带一个字体和一个背景的最小主题。安装主题并不会应用它：当前生效的主题由设置 `desk.theme.active` 指定，可以在主题工作室（右上角的调色板按钮，或命令面板中的 Themes）、通过 `desk.theme.use` 或 `endue theme apply` 选择。

主题工作室也能制作主题：“Tune a copy”（或 `desk.theme.edit`）以所选主题的副本打开编辑器，“New theme”则以 endue 主题打开。每一层都有对应的控件，包括字体、背景图片和纸张（纸张显示为一页带文字的纸，“Use Ink's paper”可去掉这一层）；整个桌面随草稿实时变化，门禁的修正列在调色板下方，Save 会把结果保存为你自己的主题（`local.<名称>`）。要把主题放进仓库、测试并发布，就用目录。

### theme 块

`app.json` 的 kind 为 `theme`，并带有 `theme` 块（`specs/app/v0/theme.schema.json`），没有 `entry`、`permissions`、`surfaces`、`contributes` 和 `autoload`：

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

`author`、`license`（主题及其文件的 SPDX 许可证表达式）、`tags`、`preview`（画廊卡片上最多五种颜色）和 `origin`（描述主题的那句话及其起点主题）用来描述主题。`light` 和 `dark` 各自包含一种 scheme。主题至少需要其中之一，缺少的一方由桌面自己的主题代替。

### 层与预设

主题共七层，每层都有默认值，所以只有调色板也是一个完整的主题：

| 层 | 键 | 取值 |
| --- | --- | --- |
| 调色板 | `<scheme>.colors` | 令牌名（camelCase）到 CSS 颜色：`docs/design-system.md` 中的角色，以及外壳和 Eris 的令牌。省略的角色保持桌面的值 |
| 材质 | `<scheme>.material` | `opacity` 0.6–1、`blur` 0–24 px、`noise` 0–0.15、`border` 0–2 px、`shadow` none、soft 或 strong |
| 字体排印 | `type` | `sans` 与 `mono` 字体栈、`scale` 0.85–1.25、`tracking` −0.02–0.05 em、`fonts` |
| 形状 | `shape` | `radius` none、subtle、soft 或 round；`density` compact、comfortable 或 spacious |
| 动效 | `motion` | `personality` snappy、smooth 或 calm |
| 背景 | `<scheme>.backdrop` | `color`，按 `angle` 绘制的 2–4 色 `gradient`，或 `fit` 为 cover 或 tile 的 `image`；以及 `glow` |
| 纸张 | `<scheme>.paper` | 文档所在的页面（文档、幻灯片、表格、阅读器）：`surface`、`text`、`textMuted` 和 `border`。省略时两种 scheme 都用 Ink 的纸张 |

`<scheme>.terminal.ansi` 为终端提供十六种颜色，`<scheme>.contrast` 给出高对比度下调色板的变化。圆角、密度、动效、字号倍率和阴影都是预设：运行时把每个名称转换成令牌（`docs/design-system.md` 的“Choosing a theme”），因此桌面重新调校预设时主题依然可用。数值都有范围，取值中不能出现 `url()`，所以任何有效的主题都始终可用。

### 门禁

桌面会让它应用的每个主题都通过门禁（`@endue-ai/ui/theme`）：文字相对背景须达到 4.5:1，边框和填充 3:1，高对比度下分别为 7:1 和 4.5:1。达不到的前景色只调整其 OKLCH 明度，且只调到刚好达标；背景色从不改变。没有 `contrast` 调色板时，主题的高对比度也用同样的方法从它自己的颜色推导出来。请在两种 scheme 下检查颜色对，让门禁无需修正。

后来加入的两个角色，每个主题也都要回应。注意状态（`statusAttention`、`statusAttentionSoft`、`statusAttentionText`）标出等待用户处理的工作：它是独立的状态，不是失败，所以请让它的色相与 `danger` 拉开距离；它的文字在卡片、页面和自身的浅色底上达到 4.5:1。除非主题想要自己的纸张，纸张都是 Ink 的。若要自己的纸张，就在每个 scheme 中设置 `paper`，通常两种 scheme 相同，好让桌面变暗时文档仍是纸张，并让 `text` 和 `textMuted` 在 `surface` 上达到 4.5:1。内置主题中 Paper & Ink 和 Amber CRT 有自己的纸张，其余使用 Ink 的纸张。

### 资源与限制

字体为 `.woff2`，图片为 `.png`、`.jpg` 或 `.webp`（不允许可能携带脚本的 SVG），须位于目录内：单个文件最多 2 MiB，合计 8 MiB。在 `license` 中写明字体的许可证，并把许可证文件放在字体旁边；内置主题保留 `fonts/OFL.txt`，以及记录上游地址和校验和的 `fonts/SOURCE.md`。桌面在外壳和每个应用框架中以 `FontFace` 加载主题的字体；背景只由外壳绘制。

### 测试主题

```bash
cargo run -p desk-cli -- app validate ../my-theme
cargo run -p desk-cli -- app test ../my-theme
```

`endue app validate` 按模式检查主题块，按限制检查文件。`endue app test` 在 SDK 测试宿主上用 vitest 运行模板中的 `tests/theme.test.ts`：它像桌面应用主题前那样，用 `compileTheme` 编译两种 scheme，并在 endue 调色板之上用 `gate` 检查；只要门禁需要修正，测试就失败并列出每一处修正。

### 以 `.desk-theme` 分享

```bash
cargo run -p desk-cli -- theme export local.my-theme     # local.my-theme.desk-theme in Downloads
cargo run -p desk-cli -- theme import ~/Downloads/dusk.desk-theme
```

`.desk-theme` 是一个 JSON 文件：`format` 为 `desk-theme/1`，`manifest` 是主题的 `app.json`，`files` 是主题块引用的文件的 base64，最大 16 MiB（ADR 0058）。导入时会先按主题应用检查，再安装到用户的主题目录，id 不在 `local.` 或 `market.` 之下时改为 `local.<名称>`；`endue theme list` 可以列出它，`endue theme remove` 可以删除它。主题工作室的 Export 和 Import 做同样的事，也接受拖放到工作室上的 `.desk-theme`。

### 市场

主题工作室的 Market 标签页列出设置 `desk.theme.markets` 以各索引的 https URL 列出的市场中的主题（ADR 0060）。默认是本仓库 `main` 分支上的 `market/themes/index.json`，从 `https://raw.githubusercontent.com/endue-ai/endue/main/market/themes/index.json` 读取。其他市场的索引可以在 `init.yaml` 中加在它之后；两个市场列出同一个 id 时，以排在前面的为准：

```yaml
settings:
  desk.theme.markets:
    - https://raw.githubusercontent.com/endue-ai/endue/main/market/themes/index.json
    - https://themes.example.com/index.json
```

每张卡片显示主题的预览颜色、名称、作者和许可证，以及它在这台桌面上的状态：Available、Installed、Update available 或 Edited。Preview 会下载 `.desk-theme`、校验其 sha256，并在不安装的情况下把它显示在整个桌面上。Install 通过带 URL 和 sha256 的 `theme.import` 把它装入，id 仍在 `market.` 之下；Apply 让它生效。更新只会替换你没有改动过的市场主题；你改过的主题会保留为你自己的。

要把主题放进这个市场，请提交一个附上它的包的 issue（第 1 步）。团队会把包和索引条目加入 `market/themes/`（第 2、3 步）：

1. 导出主题（`endue theme export <id> <file>`，或工作室中的 Export），使用 `market.` 之下的 id，并设置版本、`theme.author` 和 `theme.license`（也涵盖其字体和图片的 SPDX 表达式）。
2. 把文件以 `<name>.desk-theme` 放进 `market/themes/`，并在 `index.json`（`specs/app/v0/theme-index.schema.json`）中加入它的条目：`id`、`name`、`version`、`description`、`author`、`license`、`tags`、最多五个 `preview` 颜色、`url`（文件名）、`sha256` 和 `size`。
3. 运行 `node scripts/theme-market.mjs`。这个市场检查器属于 `just check`，会拒绝哈希或大小不符、缺少许可证、id 重复以及不是有效主题应用的包；另有测试在两种 scheme 下用门禁检查每个市场主题。

更新就是一个新版本，附带新的包、sha256 和大小。`market/themes/README.md` 中有同样的步骤。
