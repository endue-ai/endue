> 本文为中文译文，内容以[英文原版](../../../CONTRIBUTING.md)为准。

# 为 endue 做贡献

感谢你的帮助。`endue-ai/endue` 存放每个已发布版本的源代码。团队在自己的仓库中开发 endue，每次发布都以一个提交的形式
送到这里（ADR 1003）。在这里合并的改动会随下一次发布消失，因此本仓库接受 issue，不接受拉取请求。

## 哪些帮助有用

- **错误**：用“Bug report”表单提交 issue。能重现问题的最短步骤最有帮助。
- **愿望**：用“Feature request”表单提交 issue，说明你想做什么。
- **你找到的修复方法**：在 issue 中说明问题在哪里、你会怎么改。改动由团队编写，随发布一起到来。
- **给市场的主题、设计系统或视图**：提交 issue 并附上它的包。步骤见 `market/themes/README.md` 和旁边的文件夹。
- **问题，或想展示的应用**：请发到 GitHub Discussions。
- **安全弱点**：绝不要写在 issue 中。`SECURITY.md` 说明了如何私下报告。

## 自己构建

请先阅读 `AGENTS.md`：其中有仓库地图、命令，以及人和 AI 智能体共同遵守的规则。所有工作都通过 `just` 进行，CI 使用的
也是同一个入口：

```bash
just dev       # run the desktop app
just test      # unit tests (Rust and TypeScript)
just check     # formatting, lints and types
just codegen   # regenerate types from specs/
```

你可以修改 endue，并以 Apache-2.0 许可分享你的版本，但要使用自己的名称和外观；参见 `TRADEMARK.md`。

## 许可证

你为 endue 提交的文字、代码或包，按许可证第 5 条以 Apache-2.0 许可；包则按它自己写明的许可证。`brand/` 中的文件不接受
贡献；参见 `TRADEMARK.md`。
