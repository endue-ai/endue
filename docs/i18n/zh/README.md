> 本文为中文译文，内容以[英文原版](../../../README.md)为准。

<h1 align="center">
  <a href="https://endue.ai">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="../../../brand/endue/endue-original-dark-color-lockup.svg">
      <img src="../../../brand/endue/endue-original-light-color-lockup.svg" alt="endue" width="300">
    </picture>
  </a>
</h1>

<div align="center">

**UI Less is Ultimate UI.**

一个开源桌面：住在这里的秘书 Eris 操控整台电脑，做出你要的应用，并带领你的代理，一切都在同一块画布上。

[官网](https://endue.ai) · [下载](#install) · [最初的五分钟](#your-first-five-minutes) ·
[制作应用](apps/authoring.md) · [路线图](../../../docs/roadmap.md)

[![发布版](https://img.shields.io/github/v/release/endue-ai/endue?label=release)](https://github.com/endue-ai/endue/releases/latest)
[![许可证：Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue)](../../../LICENSE)
![平台：macOS](https://img.shields.io/badge/platform-macOS-lightgrey)

<a href="#install"><img src="../../../docs/media/readme/hero.gif" alt="对 Eris 输入一行：她把音量调到 30%，打开勿扰模式，加入 10:30 的 Zoom 会议，并把桌面切换到浅色模式，每一步都显示在她的卡片上，最后说出她做了什么" width="49%"></a> <img src="../../../docs/media/readme/relay.gif" alt="对 Eris 说一句话，她就同时把工作交给三个代理：光线延伸到 Claude Code 和 Codex，它们的回答沿着线回到她身边，两者的接力棒在她那里稍作停留，再传给撰写发布说明的 Miso，最后由她汇总" width="49%">

</div>

endue 是一个本身就是一套操作系统的桌面应用。终端、浏览器、Git、数据库、文档以及你的代理都以窗口的形式在同一块画布上打开，住在这里的秘书 Eris 会在它们之间，乃至在电脑本身（它的设置、其他应用和它们的窗口）之间完成你交代的事。向她要一个工具，她就把它做成应用。把一项工作交给她，她会把它分给 Claude Code、Codex 和你的 endue 代理，并让它们步调一致。每个界面都是可以在运行时改样式、重写或移除的应用。代码采用 Apache-2.0 许可，没有遥测，不需要账号也能使用。

> [!NOTE]
> endue 还很年轻，变化很快。适用于 Apple 芯片的 macOS 应用从 0.5.0 起经过签名和公证，并会自行更新。
> Windows 和 Linux 的桌面安装包尚未发布；Linux 上可以使用命令行工具。

## Eris 能做什么

在桌面上按 `Enter` 后输入，或者说“Hey Eris”。她用桌面自己的命令来回应，每走一步都显示在身旁的卡片上，最后说出她做了什么。她可以运行在这台电脑上的模型、你指定的 OpenAI 兼容服务器、你已有的代理程序上，登录后也可以运行在 endue AI 上。

### 她操控整台电脑

一句话不只到达桌面，而是到达电脑能做的一切：

- **设置。** 音量、声音输出与输入、亮度、浅色或深色、夜览和原彩显示、勿扰模式、Wi-Fi 和蓝牙、键盘背光、低电量模式、保持唤醒、锁屏与睡眠。
- **其他应用。** 她能打开应用或文档、切换过去、执行其菜单提供的操作，移动、缩放和关闭它的窗口，隐藏或退出它。你的 Mac 窗口可以作为实时卡片放在画布上，按一下就会带出真正的窗口。
- **你自己的工具。** 她按名称运行你的快捷指令，读取邮件、备忘录、提醒事项、日历和 Safari 页面，并在你批准卡片后写下备忘、草稿或日程。
- **屏幕。** 她能看屏幕，找到并指出控件，还能在你窗口后面的窗口里点击和输入，而不占用你的指针和键盘。你一碰鼠标或键盘，她就停下等待。

她做的事分等级：重要的事会先问你，一句话或一个快捷键（“stop everything”）就能停下一切，撤销会把一整个请求作为一步撤回。在 macOS 上，代理启动的程序只能在被授予的文件夹和主机范围内运行。

<img src="../../../docs/media/readme/mac.gif" alt="Mac 自己的四个窗口（Safari、邮件、日历和音乐）作为实时画面留在桌面上并排整理好；对 Eris 说一句话，她就读取 Northwind 的邮件，把通话加进 Mac 的日历并在那里显示出来，再用快捷指令播放 Focus Mix" width="100%">

### 她就在每个应用之上

你在用别的应用时，Eris 待在屏幕顶部的一座小岛里。它折叠在菜单栏中，告诉你她正在做什么；指针移上去，它就展开，
显示她和你的代理在做的事。按 `Option+Enter` 就能给她打字，正在用的应用仍留在最前面；她在那里回答，
要问你的事也在那里允许或拒绝。

<img src="../../media/readme/island.png" alt="屏幕顶部 Eris 岛的三个瞬间：等待 Codex 时折叠在菜单栏里；指针移上去后展开，列出她和两个代理正在做的事，还有 Type 按钮和麦克风；询问是否允许一个操作" width="100%">

### 要一个应用，就得到一个应用

说“帮我做一个读书清单应用”，几秒钟后就会得到一个应用，任何大脑都可以，连这台电脑上最小的本地模型也行。她从清单、笔记、计数器、计时器、表格或图表开始，或者亲手写页面，在窗口中打开，并放进启动器；它会保存自己的数据，重启后依然在。撤销即可删除。只想给你看的图表或页面是一份草图，除非你保留，否则保存一周。她做出的东西和内置应用一样是应用：打开它、改它的样式，或者请她修改。

<img src="../../../docs/media/readme/make.gif" alt="Eris 读取 Reading 笔记，用其中的四本书做出 Reading list 应用，在笔记旁边的窗口里打开，并在应用中勾掉两本书" width="100%">

### 一个桌面，容纳你所有的代理

Claude Code、Codex 和你的 endue 代理在她身边工作。把一项工作交给 Eris，她会把它拆成可以同时进行的几部分，把每一部分交给会话里已有这项工作的代理、最适合它的代理，或剩余额度最多的代理，并说明她依据的是哪个理由。每个代理以自己的头像浮在桌面上，通过一条线连着她；工作像接力棒一样从一个代理传给下一个，需要你时，她会一直拿着接力棒，直到你同意。任务面板会统计完成了多少，**工作地图**把你自己的窗口和 Eris 的每项工作画成一座座岛：按一下就到那里。

<img src="../../../docs/media/readme/agents.gif" alt="桌面上开着 Claude Code 和 Codex 各自的会话窗口；对 Eris 说一句话，她就把工作分开：Claude Code 修复不稳定的测试，Codex 更新 API 文档，endue 代理 Miso 等轮到自己后撰写发布说明；每个代理都通过一条线连着她浮在桌面上，任务面板显示谁在工作、谁在等待，直到三项全部完成" width="100%">

### 她会记住，也会学习

她把记忆保存在这台电脑上，你可以读取并清除其中的全部内容。给她演示一次任务，她就把它记成一项技能；为一连串步骤说一个短语，她就能学会。打开屏幕记忆后，她能找到你在哪里看到过某样东西。每次差事都会留下一段可以观看的简短回放，保留一周；通话或视频会配上你所用语言的实时字幕。她用一份简报开启一天，用一份总结结束一天，你回来时还会告诉你错过了什么。

## 她身边的桌面

### 平移画布，而不是切换屏幕

桌面是一整块宽阔的画布。窗口留在你放下的位置，由你在它们之间移动：滚动，或按住 Shift 拖动即可平移，
角落里的地图会显示你在哪里。把窗口拖到边缘占半个屏幕，拖到角落占四分之一；把所有窗口展开来挑一个；
为不同的工作保留不同的桌面；还可以把任意窗口移出到它自己的操作系统窗口里，之后再停靠回来。她的工作打开的窗口会聚在你窗口旁边的一座岛上，所以按键仍留在你的窗口里。

<img src="../../../docs/media/readme/canvas.gif" alt="画布平移到更多窗口再移回来，地图随之移动；一个窗口被拖到左边缘后占据半个屏幕，另一个被拖到角落后占据四分之一；所有窗口展开，供你挑选其中一个" width="100%">

### 塑造每个视图和应用，直到界面消失

屏幕上没有什么是固定的。切换主题和设计系统，重新绑定按键，或者给任意应用的页面加上你自己的样式和脚本；
可以自己动手，也可以告诉 Eris（“把笔记的文字调大”）。视图是数据，主题是不含代码的取值，
内置功能也是与你的应用采用相同文件夹格式的应用：可以替换，也可以关掉。配置档保存一组应用、设置和布局，
一步即可切换。

### 已经内置

终端、浏览器、文件管理器、笔记和 Git Studio；
电子表格、文档、幻灯片、PDF、电子书、图片、视频、压缩包和结构化数据的查看器；日历、邮件，以及汇集在同一个界面里的所有聊天服务；
查看代理和程序在做什么的 Ports、Traffic 和 Usage。
Docker Studio、API Studio、数据库客户端、Image Studio、在这台电脑上运行的语言模型的客户端等在市场里：
说出你要做的事，桌面就会提议安装对应的应用。每一个都是 [`apps/`](../../../apps/README.md) 中的应用。
想写自己的应用，就从 [`examples/`](../../../examples/README.md) 复制最小的那个，然后运行 `just dev`：
保存文件只会重新加载那一个应用。

<a id="your-first-five-minutes"></a>

## 最初的五分钟

1. **安装 endue。** 从[最新发布版](https://github.com/endue-ai/endue/releases/latest)获取并打开它
   （详见[安装](#install)）。
2. **认识 Eris。** 首次运行会介绍她，并请求使用麦克风（选 **Not now** 也行）和 endue ID
   （选 **Skip for now** 也行：没有任何功能需要账户）。
3. **打开点什么。** 按 `Mod+Alt+L`（在 macOS 上 `Mod` 就是 `Cmd`），输入 `term` 后按 Enter。
   再用同样的方法打开 `notes`。`Mod+K` 在一个列表里搜索应用、命令、文档和文件。
4. **四处走走。** 滚动，或按住 Shift 拖动，即可平移画布。把窗口的标题栏拖到左边缘，它就占据半个屏幕。
5. **吩咐一句。** 在桌面上按 `Enter` 输入一句话：“把音量调低”“把 Safari 放到左半边”“帮我做一个购物清单应用”。输入 `tile` 可以排列窗口。
6. **变成你自己的。** 在对话输入栏中输入 `theme studio`，然后用方向键和 Enter 选一个主题。

你塑造的一切都在 `~/.desk` 里：`init.yaml`、你的配置档、`keys.yaml`、你的视图和 `apps.lock`，都是可以
阅读、编辑并放进 git 的普通文件。`endue export <folder|file.zip>` 把它们带到另一台电脑（`--with-data` 还带上
桌面自身的状态，但从不包含机密），`endue import` 把它们带回且不覆盖你的 `init.yaml`，`endue doctor` 列出每个
文件以及它是否符合规范。

<a id="install"></a>

## 安装

| 平台 | 获取方式 |
| --- | --- |
| macOS，Apple 芯片 | [最新发布版](https://github.com/endue-ai/endue/releases/latest)中的 `darwin-aarch64` 磁盘映像 |
| macOS，Intel 处理器 | 未发布：请[从源码构建](#build-from-source) |
| Linux x86_64，命令行 | `curl -fsSL https://github.com/endue-ai/endue/releases/latest/download/install-cli.sh \| sh`，或[最新发布页面](https://github.com/endue-ai/endue/releases/latest)上的 `endue-cli` 压缩包 |
| Windows、Linux 桌面 | 尚未发布：请[从源码构建](#build-from-source) |

在 macOS 上，将磁盘映像的 SHA-256 与发布页上的 `SHA256SUMS-macos` 核对后，打开映像，将 `endue.app` 复制到
“应用程序”文件夹。之后应用会自行提示新版本。

官方命令为 `endue`。可以在源码目录运行 `cargo run -p desk-cli -- --help` 试用。在当前主版本中，
现有脚本可以继续使用 `desk`。

<details>
<summary>从 Desk 或 0.4.0 及更早版本升级</summary>

endue 是原名 Desk 的图形界面应用。0.5.0 将应用的标识符改为 `ai.endue.desktop`，因此它不会接管早期的副本，
而是以新的配置档启动。要保留早期的配置档，请退出 endue，并在首次启动前将
`~/Library/Application Support/ai.endue.desk` 复制为 `~/Library/Application Support/ai.endue.desktop`。

- 在 macOS 上退出 Desk，打开新的 `.dmg`，运行 `Install endue.command`。安装程序通过应用包标识符在“应用程序”中
  找到原来的副本，即使改过名也会原地更新。如果有多个副本或其他同名应用，请在已挂载的磁盘映像中打开终端，
  运行 `"./Install endue.command" --to "/Applications/Studio.app"`，将示例路径替换为现有 Desk 应用或
  尚未使用的路径。
- 在 Windows 或 Linux 上，如果发布页提供与原安装包相同的格式，请选择该格式。Windows 会沿用安装目录，
  Debian 的软件包名仍为 `endue-desk`。
- 重新打开应用即可沿用 `~/.desk` 中的配置档和 `apps.lock`，以及原来的设置、授权和凭据引用。

首次启动支持应用格式的版本时，endue 会转换已保存的应用列表、配置档和授权。修改配置文件前，系统会在同一目录保留以 `.pre-app` 结尾的备份。包含可执行代码的社区应用需要由作者使用当前 SDK 重新构建并发布。

</details>

<details>
<summary>Linux x86_64 服务器上的命令行工具</summary>

发布页面上的 `install-cli.sh` 会下载该版本的压缩包，用 `SHA256SUMS-cli` 校验，放到 `~/.local/share/endue/cli`，并把 `endue` 链接到 `~/.local/bin`；加上 `--no-profile` 则不会改动你的 shell 启动文件。要手动完成同样的步骤，从[最新发布版](https://github.com/endue-ai/endue/releases/latest)把 `endue-cli_<version>_linux-x86_64.tar.gz` 和 `SHA256SUMS-cli` 下载到空目录。运行 `sha256sum -c SHA256SUMS-cli`，再用 `tar -xzf endue-cli_<version>_linux-x86_64.tar.gz` 解压。将 `ENDUE_BRAIN_URL` 设为你的 brain v0 服务，然后运行 `./endue-cli_<version>_linux-x86_64/bin/endue run "hello"`。
[验证已签名的 CLI 版本](../../../docs/releasing.md#verify-a-linux-cli-download)

</details>

## endue 与 endue.ai

[endue.ai](https://endue.ai) 是同一个团队打造的智能体平台：在云端为你工作的智能体。这个应用则是它们前来落脚的
开源桌面。用 endue ID 登录后，你的 endue 智能体和空间就会与本地的智能体一起出现在桌面上。

登录是可选的。没有账户时，Eris 运行在这台电脑上的模型上，或运行在你已有的智能体程序上，
这个仓库里的一切都能正常工作。endue AI 和 endue ID 是闭源服务；应用只通过
[`specs/`](../../../specs) 中的公开契约访问它们。

**隐私。** endue 不收集任何遥测数据。只有在你从崩溃卡片上允许之后，才会发送崩溃报告，
报告中既没有你的姓名，也没有电脑名称。

## 为什么是 endue

想象一个构建者的车库：一个房间里，构建者在中间工作，助手记住并询问，机械臂动手，每一面墙都以构建者想要的
形状呈现工作。endue 就是你电脑里的那个车库：一件每天使用的工具，智能体原生，能把你的数据画成任何视图，
并且由你随意重塑。它现在在哪里、要去哪里，见 [`docs/roadmap.md`](../../../docs/roadmap.md)。

<a id="build-from-source"></a>

## 从源码构建

```bash
pnpm install
just check && just test
just dev
```

你需要 Rust（版本固定在 `rust-toolchain.toml` 中）、Node 22+、pnpm、`just`，以及应用的 Chromium（CEF）所需的
cmake 和 ninja，CEF 在首次构建时下载；在 Linux 上还需要 GTK 3、xdo、AppIndicator 和 ALSA 的头文件。运行时测试在与应用
同一版本的无头 Chromium 中运行，`just test-e2e` 会在首次运行时把它下载到 `~/.cache/desk`。请用 `just test-e2e` 运行测试，
不要直接调用 Playwright。

## 了解更多

| 我想…… | 从这里开始 |
| --- | --- |
| 编写应用、视图或主题 | [`docs/apps/authoring.md`](apps/authoring.md)、[`examples/`](../../../examples/README.md) |
| 看看内置了什么 | [`apps/`](../../../apps/README.md) |
| 了解各层如何协同工作 | [`docs/architecture.md`](architecture.md) |
| 了解某个决策的原因 | [`docs/adr/`](../../../docs/adr) |
| 看看 endue 要去哪里 | [`docs/roadmap.md`](../../../docs/roadmap.md) |
| 报告缺陷或提出改动建议 | [`CONTRIBUTING.md`](CONTRIBUTING.md)、[`AGENTS.md`](../../../AGENTS.md)（地图，面向人和 AI 智能体） |
| 报告漏洞 | [`SECURITY.md`](SECURITY.md) |

## 许可证

代码采用 [Apache-2.0](../../../LICENSE) 许可。endue 和 Eris 的名称、标志以及 `brand/` 中的插图不在此许可范围内：
参见 [brand/LICENSE](../../../brand/LICENSE) 和 [TRADEMARK.md](TRADEMARK.md)。
