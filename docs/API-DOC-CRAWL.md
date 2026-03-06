# 抓取「服务端API文档」下所有页面

> 说明：本文记录的是 v1 单厂商脚本流程。团队当前默认使用 v2 统一入口：`scripts/run-monitor-v2.js`。  
> 以 v2 为准时，请优先阅读 `docs/MULTI-PROVIDER-ARCH.md` 与 `docs/DATA-STRUCTURE.md`。

左侧栏的「服务端API文档」由前端 JS 动态渲染，静态 HTML 里没有完整目录，因此采用「从种子页发现链接」的方式收集 URL，再批量抓取、清洗、标准化。  
比对时需要**三级层级**：`服务端API文档` → `通用文字识别相关接口`（二级）→ `通用印刷体识别`（具体接口/叶子），最后一层按文档内容做变更比对。

## 流程概览

1. **发现链接**：从种子页出发，解析页面内所有 `/document/product/866/{id}` 链接及上一篇/下一篇，广度优先直到无新链接。
2. **批量抓取**：按发现结果对每个 URL 抓取 HTML，落盘到 `data/raw/{date}/866-{id}/`。
3. **构建层级**：从「API 概览」页 (866-33515) 解析出「二级分类 → 具体接口」映射，得到 `data/discovered/api-docs-866-hierarchy.json`（一级固定为「服务端API文档」）。
4. **批量清洗与标准化**：对每个已抓取目录执行 02-clean、03-normalize，得到 `data/clean/{date}/866-{id}/clean.json` 与 `normalized.json`；**最后一层**的变更比对基于各文档的 `page_hash` / `section_hashes`。

## 1. 发现链接

```bash
node scripts/00-discover-api-docs.js [maxPages]
```

- 种子 URL 写在脚本内（服务端 API 文档入口 17603、简介 33514、API 概览 33515）。
- 结果写入 `data/discovered/api-docs-866.json`，包含 `urls` 数组与 `discovered_at`、`total`。
- `maxPages` 可选，默认 300，例如 `node scripts/00-discover-api-docs.js 20` 只发现前 20 页（便于试跑）。请求间隔约 400ms，避免限流。

## 2. 构建三级层级（可选，用于按层级做比对报告）

在已抓取到 `866-33515`（API 概览）的前提下执行：

```bash
node scripts/00-build-hierarchy.js [date]
```

- 从 `data/raw/{date}/866-33515/raw.html` 解析所有 h2（二级分类）及其下指向 `/document/api/866/` 或 `/document/product/866/` 的链接，生成 `data/discovered/api-docs-866-hierarchy.json`。
- 结构为：`level1: "服务端API文档"`，`level2_groups: { "通用文字识别相关接口": [ { id, title, url }, ... ], ... }`。其中 `title` 来自 API 概览表格中的接口英文名，具体文档的中文标题（如「通用印刷体识别」）在对应 `clean.json` 的 `title` 字段。

## 3. 仅抓取「服务端 API 文档」范围（推荐）

若只需左侧栏 **服务端 API 文档** 下的内容（不含产品简介、客户端 SDK、第三方教程等），先生成缩小后的列表再抓取：

```bash
# 依赖：已存在 api-docs-866-hierarchy.json（先抓过 866-33515 并执行 00-build-hierarchy）
node scripts/filter-server-api-only.js
node scripts/01-fetch-batch.js [date] data/discovered/api-docs-866-server-only.json
```

- `filter-server-api-only.js` 生成 `data/discovered/api-docs-866-server-only.json`（约 102 个 URL：层级内接口页 + `config/server-api-doc-ids.yaml` 中的入口与通用小节）。
- 入口与通用小节可在 `config/server-api-doc-ids.yaml` 的 `section_doc_ids` 中增删。

## 4. 批量抓取（全量 866 文档）

先完成发现，再执行：

```bash
node scripts/01-fetch-batch.js [date]
```

- `date` 可选，默认当天（YYYY-MM-DD）。
- 默认读取 `data/discovered/api-docs-866.json`（全量发现，约 190 个 URL），对每个 URL 请求并保存到 `data/raw/{date}/866-{id}/raw.html` 和 `meta.json`。
- 仅抓服务端 API 时使用：`node scripts/01-fetch-batch.js [date] data/discovered/api-docs-866-server-only.json`。

## 5. 批量清洗与标准化

```bash
node scripts/run-clean-normalize-batch.js [date]
```

- 扫描 `data/raw/{date}/` 下所有子目录（存在 `meta.json` 的视为有效），对每个 id 依次执行：
  - `node scripts/02-clean.js {date} {id}`
  - `node scripts/03-normalize.js {date} {id}`
- 产出在 `data/clean/{date}/{id}/clean.json` 与 `normalized.json`。
- 若只处理指定列表（防止全量冗余处理），可传列表文件：  
  `node scripts/run-clean-normalize-batch.js [date] data/discovered/api-docs-866-server-only.json`

## 6. 单页用法（与原有流程一致）

- 只抓单页：在 `config/targets.yaml` 配置一个 target，执行 `01-fetch.js`、`02-clean.js`、`03-normalize.js`（不传 id）。
- 对已抓取的某页做清洗/标准化：  
  `node scripts/02-clean.js 2026-02-27 866-33515`  
  `node scripts/03-normalize.js 2026-02-27 866-33515`  
  其中 `866-33515` 为 `data/raw/2026-02-27/866-33515` 对应的 id。

## 7. 配置文件

- `config/api-doc-seeds.yaml`：仅作说明用，种子 URL 当前写死在 `00-discover-api-docs.js` 中，与文档保持一致即可。
- 发现结果：`data/discovered/api-docs-866.json`（可纳入版本控制或每日生成）。
- 层级结果：`data/discovered/api-docs-866-hierarchy.json`（服务端API文档 → 二级分类 → 具体接口列表）。

## 8. 解析粒度与最后一层比对

- **三级层级**：一级固定为「服务端API文档」；二级（如「通用文字识别相关接口」）和三级（具体接口文档 id）由 `00-build-hierarchy.js` 从 API 概览页解析得到，用于在报告中按「分类 → 接口」分组展示。
- **每篇文档的 clean/normalized**：  
  - 若页面有 h2/h3，则解析出 `toc` 与 `sections`（含空正文的章节也会保留，以维持目录完整）。  
  - 若页面无 h2/h3（如「调用方式」类目录页），则整页正文作为单一段落「正文」，保证有可比对的 `page_hash` 与 `section_hashes`。  
- **变更比对**：以「最后一层」即每个具体接口文档为单位，对比其 `normalized.json` 的 `page_hash` 与 `section_hashes` 即可判断该文档是否有变更；报告可按 `api-docs-866-hierarchy.json` 的二级分类汇总「哪些接口有更新」。

## 9. 注意事项

- 遵守站点 robots 与限流：发现与抓取均带延迟，请勿频繁全量跑。
- 若左侧栏改版或 URL 规则变化，需相应调整种子或解析逻辑。
- 发现阶段可能包含「产品简介」等非服务端 API 的 866 下文档；若只需纯 API 文档，可事后按 `id` 或 `title` 过滤。

## 10. 面向需求的最小流程（推荐）

你的前置需求：
1) 先比对 API 概览页 `866-33515` 的接口列表增减  
2) 再比对五类接口下每个接口文档差异

可直接按下面顺序执行：

```bash
# A. 构建当日层级快照（以 33515 为源）
node scripts/00-build-hierarchy.js [date]

# B. 生成“仅服务端API + 五类接口”列表
node scripts/filter-server-api-only.js

# C. 只抓这个列表（避免全量 866 冗余）
node scripts/01-fetch-batch.js [date] data/discovered/api-docs-866-server-only.json

# D. 只清洗这个列表
node scripts/run-clean-normalize-batch.js [date] data/discovered/api-docs-866-server-only.json

# E1. 步骤1：比对 API 概览接口清单新增/减少（按五类）
node scripts/04-compare-overview-list.js [currDate] [prevDate]

# E2. 步骤2：比对五类接口下每个接口文档 hash 差异
node scripts/05-compare-interface-diffs.js [currDate] [prevDate]
```

输出文件：
- `data/diff/{currDate}/overview-list-diff.json`
- `data/diff/{currDate}/interfaces-diff-5groups.json`

另见：`docs/DATA-STRUCTURE.md`（data 下每个目录/文件作用、排查与查看路径）。
