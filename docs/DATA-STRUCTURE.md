# data 目录说明（v2）

## 一眼看懂

`data` 下只保留 `providers/`，按厂商隔离存储：

- `data/providers/tencent/...`
- `data/providers/aliyun/...`

每个厂商目录都包含同样的子目录：`raw` / `clean` / `discovered` / `diff` / `runs`。

---

## 1) raw：原始抓取证据

路径示例：`data/providers/tencent/raw/2026-02-28/866-33526/`

- `raw.html`：页面原始 HTML
- `meta.json`：抓取元信息（URL、状态码、时间、字节数）

用途：可追溯、可重放清洗（不必重抓）。

---

## 2) clean：清洗与标准化结果

路径示例：`data/providers/aliyun/clean/2026-02-28/aliyun-api-.../`

- `clean.json`
  - `toc`
  - `sections[].text`
  - `sections[].html`（保留表格/段落/标题结构）
- `normalized.json`
  - `page_hash`
  - `section_hashes`
  - `section_html_hashes`

用途：接口页细粒度 diff 的输入。

---

## 3) discovered：目录与目标列表

路径示例：`data/providers/tencent/discovered/`

- `hierarchy-{provider}.json`：当前最新层级（由 overview 页解析）
- `targets-{provider}-{date}.json`：当日目标抓取列表
- `history/hierarchy-{provider}-{date}.json`：每日层级快照

用途：做“API 概览列表增减”对比（步骤1）。

---

## 4) diff：对比结果（最常看）

路径示例：`data/providers/tencent/diff/2026-02-28/`

- `overview-list-diff-{provider}.json`
  - 步骤1：概览页分组下接口列表的新增/减少
- `interfaces-diff-{provider}.json`
  - 步骤2：接口页逐一差异（added/removed/changed/unchanged + 章节差异）

---

## 5) runs：本次运行产物索引

路径示例：`data/providers/aliyun/runs/aliyun-2026-02-28.json`

内容是一个清单，记录本次运行输出文件路径，便于快速定位。

---

## 你应优先看哪些文件

### A. 观察 API 概览是否有接口增减（步骤1）

- `data/providers/{provider}/diff/{date}/overview-list-diff-{provider}.json`

### B. 观察最细粒度接口差异（步骤2）

- `data/providers/{provider}/diff/{date}/interfaces-diff-{provider}.json`

深入到某个接口：

- `data/providers/{provider}/clean/{date}/{id}/normalized.json`
- `data/providers/{provider}/clean/{date}/{id}/clean.json`

---

## AI 介入建议（v2）

- 低成本：直接让 AI 读取两份 diff 文件，输出日报摘要与风险点。
- 进阶：对 `status=changed` 的接口再读取 clean.json（today/yesterday），生成参数表/错误码变化解释。
- 长期：把 diff 入库，做跨厂商趋势分析（按周/月）。
