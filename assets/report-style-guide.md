# Markdown 与 HTML 报告视觉与编译规范（Editorial Monograph）

## 一、单源编译（Single-source render）

所有定性报告由结构化 `report-spec.json` + `evidence-index.json` + `claim-ledger.json` + `metrics-ledger.json` 经 `node "<Q>/scripts/quali.mjs" render <run-dir>` 一次同步编译出内容 100% 一致的 `report.md` 与离线单文件 `report.html`。所有字段保持纯结构化文本，统一由编译器渲染 HTML。

## 二、四组视觉领词（Style Leading Words）

1. **`Editorial Monograph Paper`**：温润纸面底色（`#F5F2EB`）、象牙白内容面板（`#FDFCF9`）、深墨字色（`#171816`）、宋体/衬线标题配黑体正文与 `1px` 发丝线（`#D6D2C7`），用留白、字阶与纸面对比建构秩序，不用 `border-left` 装饰彩条、重投影或背景装饰水印字。
2. **`Structural Infographic Metaphors`**：全部 8+1 套主方法各自拥有不可互换的数据驱动 SVG 结构图：
   - **Ogilvy**：L1 → L4 纵深下潜阶梯 + 文化张力桥（缺证时显式呈现虚线降级截止线）；
   - **NeedScope**：六区哑光极坐标情感轮盘 + 不确定性虚线环 + 自动防碰撞编号图例（保持二维连续空间）；
   - **GWTB**：单品牌 2×2 建筑感策略板或 2–8 品牌并排对照矩阵（带官方性/标题层降级标识）；
   - **TBWA**：冷峻双栏 `STOP（惯例）→ FRICTION → START（愿景）` 颠覆张力桥与 `FINE LINE` 虚线界限（采用深墨配哑光赭石）；
   - **Lévi-Strauss**：二元对立轴 + 中介转换枢纽 + 可证伪趋势分支拓扑；
   - **消费任务与价值链**：情境 → 核心任务 → 期望结果流 + A–C–V 阶梯链（实线=同受访者显式链，虚线=跨文本聚合假设）；
   - **品牌关系**：关系演变事件时间轴 + 无总分 BRQ 六构面质性证据带（逐构面定性呈现）；
   - **品牌社群**：成员—品牌—成员关系网络结构图（未证实互链保持虚线）+ 社群三标志；
   - **通用归纳主题分析**：*FT/Economist* 风格直标编码频次水平 SVG 条形图 + 主题张力聚类。
3. **`Quiet Citation Surface`**：正文原音居于浅色柔底引文条中，仅展示干净短代号（`[E01]`、`[E02]`）与说话者/角色信息；反证紧跟主张置于 `1px dashed` 边界框内；所有机器定位符（`record_id`、`source_id`、`dataset_id`、`locator`、文件名）统一收拢进默认折叠的附录 `<details>`。
4. **`Monochrome-plus-Method Accent`**：共享中性纸墨骨架，每种方法仅使用单一低饱和哑光强调色。

## 三、统一阅读顺序与 1440×900 首屏标准

1. **先看答案**：1 句短回答标题 + 3–5 条单句结论 + 1–3 条单句建议 + 整体置信度与边界；1440×900 首屏无需滚动即可完整看到答案标题与至少 3 条短结论。
2. **数据来源**：按原始文件逐行登记来源等级、覆盖状态、逻辑记录数、证据角色与样本缺口；表格保持「文字左对齐换行、数字右对齐等宽」。
3. **方法专用结构图与推理**：呈现所选主方法数据驱动 SVG 主图及对应推理结构；已确认辅助镜头仅放于所深化主张之下。
4. **主张、支持原音与反证**：逐条展示可反驳主张、独立支持原音、反证或反证检索记录、高/中/低置信度及适用边界。
5. **折叠附录**：原始抽样、数据范围与分析确认口径、详细证据溯源索引（内含机器可回溯定位符）、未读盲区与局限下一步。

## 四、导航、沙箱清洁、水印与打印

- 左侧深墨目录导航采用纯内存切换（桌面 `>= 1180px` 默认展开，移动端 `< 860px` 默认收起，零浏览器存储调用以保证不透明沙箱安全）。
- 头部内置确定性内容摘要锚点 `<meta name="artifact-version" content="...">`，兼容交付后可选 `open-artifact` `网页批注（Artifact Annotation）`；若经网页批注返修，回写 `report-spec.json`（或上游清单）再重跑 `quali.mjs render`。
- 全库统一署名水印（`阿祖不看 TVC · demyth.info`）由 `scripts/lib/report-assembly.mjs` 自动注入，屏幕端低干扰、打印端保留且自动隐藏导航与防止卡片拆页。
- 运行 `node "<Q>/scripts/quali.mjs" visual-smoke report.html <out-dir>` 在单次无头 Chromium 会话中完成桌面 1440×900 首屏、方法主图、移动 390px 与打印 PDF 自检。
