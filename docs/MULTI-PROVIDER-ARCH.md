# 多厂商架构设计（Tencent + Aliyun）

## 目标

在不改动“抓取 -> 清洗 -> 标准化 -> 两步对比”核心逻辑的前提下，支持新增厂商（如阿里云）。

## 设计原则

- **核心流程通用**：fetch / clean / normalize / compare 不因厂商变化而重写。
- **厂商差异下沉**：概览页地址、分组名称、链接规则放在 provider 配置里。
- **数据隔离**：每个厂商独立目录，避免混淆与覆盖。

## 当前实现（v2）

统一入口脚本：

- `scripts/run-monitor-v2.js`

Provider 配置：

- `config/providers/tencent.yaml`
- `config/providers/aliyun.yaml`

数据落盘（按厂商隔离）：

- `data/providers/{provider}/raw/{date}/...`
- `data/providers/{provider}/clean/{date}/...`
- `data/providers/{provider}/discovered/...`
- `data/providers/{provider}/diff/{date}/...`

## 统一输出格式

- `discovered/hierarchy.json`：概览页解析后的分组 -> 接口列表
- `clean/{date}/{id}/clean.json`：章节 text + html（保留表格结构）
- `clean/{date}/{id}/normalized.json`：hash 化标准结果
- `diff/{date}/overview-list-diff.json`：步骤1（概览接口增减）
- `diff/{date}/interfaces-diff.json`：步骤2（接口页逐一差异）

## 运行方式

```bash
# 腾讯云
node scripts/run-monitor-v2.js --provider tencent --date 2026-02-28 --prev-date 2026-02-27

# 阿里云（可先限量验证）
node scripts/run-monitor-v2.js --provider aliyun --date 2026-02-28 --limit 20
```

参数说明：

- `--provider`：`tencent` / `aliyun`
- `--date`：当天快照日期
- `--prev-date`：对比日期（默认前一天）
- `--limit`：仅抓前 N 条目标（用于试跑）

## 关于“准确性验证”

已完成：

- 腾讯云：完整流程可跑通，支持 55 条目标范围（五类接口 + 服务端 API 必要页）。
- 阿里云：基于 API 概览页可解析 10 大类接口目录，抓取/清洗/标准化链路可跑通（已限量验证）。

建议上线前再做两项校验：

1. 连续两天真实跑数，确认 diff 从 `added` 过渡到 `changed/unchanged` 正常。
2. 对 5~10 个关键接口手工比对网页与 `clean.json`（检查表格/段落结构保真）。
