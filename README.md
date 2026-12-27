[Planner’s Desk 总览](https://github.com/thePlannerIvan)　/　核心工作流 · 研究

# <img src="assets/planners-quali-box.svg" width="32" alt="" /> Quali Box

同一个问题，受访者往往有不同的说法。Quali Box 从访谈、评论和开放题回答中归纳主题，梳理它们之间的关系。你可以沿着一条发现回看原话，也可以找出与它相反的说法。

[![Quali Box · 整理访谈和评论，回查原话与反例。](https://demyth.info/skills/media/desk/planners-quali-box.webp)](https://demyth.info/skills/#planners-quali-box)

<details>
<summary>English · First example</summary>

Quali Box groups interview transcripts, reviews and open-ended responses into themes and shows how they relate. Trace a finding back to the original comments, including those that challenge it.

Download [24 simulated interview excerpts](examples/moments.csv) into your project folder.

> Use planners-quali-box to explore the simulated interviews in moments.csv. When do people feel like getting a drink, and why? Review the material and confirm the approach with me first. Map related motives across situations. Include quotes, sources and counterexamples in an offline report.

</details>

[Planner’s Desk](https://demyth.info/skills/) · 阿祖不看 TVC · [AGPL-3.0](LICENSE)

## 安装

在项目文件夹里，把下面这段话发给有终端权限的 AI 助手。

> 请在当前项目安装 planners-fact-check、planners-quali-box。从 github.com/thePlannerIvan 下的同名仓库逐个用 npx skills add 安装。请使用 Node.js 20+，安装 Fact Check。CSV 直接读取，Excel 另需 Python 与 openpyxl（xlsx）或 xlrd（xls）。 请检查依赖和工具能否运行，再告诉我怎样打开结果。

使用 DeepSeek Harness 时，可在 [Planners Form](https://github.com/thePlannerIvan/planners-form) 勾选 planners-fact-check、planners-quali-box。本机运行环境仍需单独准备。

<details>
<summary>手动安装（macOS / Linux，项目根目录）</summary>

请使用 Node.js 20+，安装 Fact Check。CSV 直接读取，Excel 另需 Python 与 openpyxl（xlsx）或 xlrd（xls）。

```bash
npx skills add https://github.com/thePlannerIvan/planners-fact-check --skill planners-fact-check -y
npx skills add https://github.com/thePlannerIvan/planners-quali-box --skill planners-quali-box -y
```

</details>

## 第一次使用

把 [24 份模拟访谈摘录](examples/moments.csv) 保存在项目文件夹里。

> 用 $planners-quali-box 读一读 moments.csv 里的模拟访谈。人们在一天中的哪些时刻想喝点什么？先看材料，和我确认分析思路。再从原话里归纳动机，把不同场景的联系画出来，找出不符合这个解释的回答。请在离线报告里保留原话和出处。

打开 report.html，找一找两位下午买茶的人。一个人想离开工位，换成外卖就没意思了。另一个人只是口渴，带了水壶就不买了。展开反例，看看同一件事为什么有不同的解释。

示例人物和经历均为虚构。换成自己的资料时，CSV、TSV、JSON 或 JSONL 里每条记录至少保留编号、匿名说话者和原话。访谈摘录可另加问题和上下文。

遇到缺列提示，请核对表头与正文列。找不到 Fact Check 时，在同一项目重装两项。报告可离线阅读，想继续写提案时再把报告和原始材料交给 [Proposal](https://github.com/thePlannerIvan/planners-proposal)。

[技术说明](TECHNICAL.md) · [使用规则](SKILL.md)

## 品牌边界、开源协议与商业合作

- **许可协议**：以 [AGPL-3.0-only](LICENSE) 发布，允许商业使用；若对外提供修改版或网络服务，须按协议公开对应源码。
- **署名与商标**：请保留 [NOTICE](NOTICE) 中的作者与来源信息；Skill 内部来源识别默认不写入最终客户交付物。修改或衍生版本请标注 fork 且不得暗示官方背书，详见 [TRADEMARK.md](TRADEMARK.md)。
- **商业支持**：企业定制研究框架、私有部署或闭源商业授权，请联系 `Lawyif@163.com` 或访问 [demyth.info](https://demyth.info)，详见 [COMMERCIAL.md](COMMERCIAL.md)。

## 相关项目

[Quanti Box](https://github.com/thePlannerIvan/planners-quanti-box) · [Fact Check](https://github.com/thePlannerIvan/planners-fact-check) · [Proposal](https://github.com/thePlannerIvan/planners-proposal)
