# Quali Box 技术说明

[返回使用指南](README.md)

## 架构与机制细节

- **方案确认（Plan Sign-off）**：阶段 0 完成`数据体检`后暂停并在对话中输出方案清单（数据结构、推荐方法、预期回答边界），获用户明确确认后才进入编码与全量分析。
- **公共模组解析（`scripts/lib/planners-modules.mjs`）**：本 Skill 仅解析并消费 `planners-fact-check`（负责 `source-index/4.0.0` `来源台账（Source Index）`登记与盲区核对），按以下顺序查找（只解析、不自动克隆）：
  1. `$PLANNERS_MODULES_HOME/planners-fact-check`
  2. 祖先目录下的平铺兄弟 `<skills-root>/planners-fact-check` 或 monorepo 分类目录
  3. `$PLANNERS_MODULES_INSTALL_DIR/planners-fact-check` 或 `~/.planners-modules/planners-fact-check`
- **零重型 ML / npm 依赖**：主 CLI（`scripts/quali.mjs`）100% 纯 Node ESM 运行 CSV/TSV/JSON/JSONL 入库（含可选 `repaired_from` `修复溯源（Repaired Lineage）`）与全部 `corpus` 原语（含零外部依赖 `prepack` 2–3gram TF-IDF 粗聚类与 `expand` 100% 无损展开回写不可变 `analysis-dataset.jsonl`）；仅在直接读取 `.xlsx`/`.xls` 多工作表工作簿时调用可选轻量 Python 辅助脚本（`scripts/lib/read_excel.py`，需 `openpyxl` / `xlrd`，缺失时给出单行安装提示）。

```bash
# 检查 planners-fact-check 模组解析是否就绪
node scripts/lib/planners-modules.mjs --check
```

## 目录结构

```text
planners-quali-box/
├── SKILL.md
├── GLOSSARY.md          # 领域词表与术语边界
├── agents/openai.yaml
├── assets/              # 瑞士纸白出版风（Swiss Paper-White Editorial）报告骨架、排版与观察性短题规范（8+1 套结构图由脚本数据驱动直出）
├── contracts/           # 4 份规范化清单与报告规格 JSON Schema
├── evals/               # 合成语料、方法测试夹具、评分标准与统一回归入口（evals/run.mjs）
├── references/          # 8+1 种主方法、分阶段细则（stages.md）、辅助镜头、CLI 配置约定与网络研究规范
└── scripts/             # 主 CLI（quali.mjs）与核心库（lib/）
```

## 回归测试

```bash
node evals/run.mjs
```

## 兼容入口

已有逐页撰写流程可继续使用 [Bypage](https://github.com/thePlannerIvan/planners-bypage)。

## English Summary

Planners Quali Box is an evidence-grounded qualitative research Skill for interviews, social posts, reviews, and open-ended responses. It inspects corpus viability, supports auditable `repaired_from` dirty-export lineage, runs zero-ML four-stage cluster-audited coding into an immutable `analysis-dataset.jsonl` snapshot, recommends one of 8+1 frameworks, waits for explicit user confirmation before coding, runs counter-evidence audits, and delivers a 100%-expanded Markdown report alongside a Swiss paper-white progressive-disclosure single-file HTML report.
