# 05: 定性 Skill 文档瘦身、旧规退役清扫与美津浓 1,501 条实盘验收

**What to build:** 按 `planning-before-create-skill` 与 `writing-for-agents` 完成 `planners-quali-box` 的文档同步与全链路旧设计退役清扫：将 `SKILL.md` 严控在 70–90 行内且恪守 `OKR / Tools / Playbook` 单源无重复分工，全面切换为 `分析底表（Analysis Dataset）` 术语并在按需参考文档中补齐 `repaired_from`、`聚类审计编码` 分流纪律与观察性短题写法（隔离因果说服动词）；跑通全套静态与黑盒验收，并用 1,501 条真实社媒评论数据重编定性报告完成升级前后视觉对照验真。

**Blocked by:** 01: 脏数据 `repaired_from` 修复溯源与 `分析底表` 快照契约, 02: 零重型依赖 `corpus prepack / expand` 聚类审计编码管线, 03: 指标门禁精度校准与四位分子日期正则修复, 04: 瑞士纸白渐进折叠简报流、左侧轻量纸白目录与水印防遮挡

**Status:** done

- [x] `SKILL.md` 保持在 70–90 行，恪守 `OKR / Tools / Playbook` 单源归属，术语与 `GLOSSARY.md` 100% 对齐，通过清晰 Context Pointer 挂接 `repaired_from`、`prepack/expand` 四段式聚类审计编码与观察性短题指南
- [x] 完成全链路 Deprecation Sweep：参考文档、视觉指南与测试中彻底清扫 `#111` 大黑首屏、深色抽屉、单向 `编码语料` 主称谓及强迫辅助指标全入正文的退役表述
- [x] `node evals/run.mjs` 全部套件、`lint_skill.py` 与 `validate_library.py --source-only` 全部 0 错误通过
- [x] 用既有 1,501 条真实评论项目执行 `render` → `check --strict-files` → `visual-smoke` 并目检桌面首屏、左侧轻目录、展开折叠态、方法图与移动视口截图确认零视觉异常
