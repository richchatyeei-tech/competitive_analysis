# AI 报告模块（Coze）

本模块目标：把 `daily/weekly` diff 文件整理成一次 Coze 聊天请求（仅 user message，不注入 system prompt）。

## 1) 生成请求体

```bash
node /opt/vibe_coding-learning/competitive_analysis/scripts/build-coze-request.js \
  --report-type daily \
  --date 2026-02-28 \
  --prev-date 2026-02-27 \
  --bot-id 7606007677902766095 \
  --user-id 123 \
  --output /opt/vibe_coding-learning/competitive_analysis/data/reports/daily/2026-02-28/templates/coze-request-template.json
```

说明：
- `--max-docs` 可选，默认 `200`，用于限制 changes 明细数量，避免请求过大。
- `--report-type` 可选：`daily`（默认）/`weekly`。
- 脚本会读取：
  - `data/providers/tencent/diff/<report_type>/<date>/overview-list-diff-tencent.json`
  - `data/providers/tencent/diff/<report_type>/<date>/interfaces-diff-tencent.json`
  - `data/providers/aliyun/diff/<report_type>/<date>/overview-list-diff-aliyun.json`
  - `data/providers/aliyun/diff/<report_type>/<date>/interfaces-diff-aliyun.json`

对比文件目录约定：
- 日报：`data/providers/<provider>/diff/daily/<date>/...`
- 周报：`data/providers/<provider>/diff/weekly/<date>/...`（默认对比 `date-7`，可用 `--prev-date` 覆盖）

## 2) 调用 Coze（无 system prompt）

```bash
curl -X POST 'https://api.coze.cn/v3/chat?' \
  -H "Authorization: Bearer <YOUR_COZE_TOKEN>" \
  -H "Content-Type: application/json" \
  -d @/opt/vibe_coding-learning/competitive_analysis/data/reports/daily/2026-02-28/requests/coze-request.json
```

## 3) 一体化脚本（组装 + 发起 + 轮询）

```bash
node /opt/vibe_coding-learning/competitive_analysis/scripts/run-coze-report.js \
  --report-type daily \
  --date 2026-02-28 \
  --prev-date 2026-02-27 \
  --bot-id 7611774742336438322 \
  --user-id 123 \
  --token-post "<YOUR_COZE_TOKEN_FOR_POST>" \
  --token-get "<YOUR_COZE_TOKEN_FOR_GET>" \
  --max-docs 120 \
  --timeout-ms 30000 \
  --max-rounds 1 \
  --poll-interval-ms 2500
```

说明：
- 如果发起与轮询使用同一 token，可只传 `--token`。
- 轮询最长 30 秒；即使传入更大值，也会自动截断到 30 秒。
- `--max-rounds` 用于控制轮询轮数（每轮最长 30 秒）。例如 `--max-rounds 3` 表示最多轮询约 90 秒。
- 如果出现 `done=false`，结果文件会给出 `resume_command`，可直接复制后续轮询。

只轮询已有会话（不重新发起）：

```bash
node /opt/vibe_coding-learning/competitive_analysis/scripts/run-coze-report.js \
  --report-type daily \
  --date 2026-02-28 \
  --bot-id 7611774742336438322 \
  --token "<YOUR_COZE_TOKEN>" \
  --conversation-id "<conversation_id>" \
  --chat-id "<chat_id>" \
  --timeout-ms 30000 \
  --poll-interval-ms 2500
```

输出文件：
- `data/reports/<report_type>/<date>/requests/coze-request.json`（发送请求体）
- `data/reports/<report_type>/<date>/logs/coze-chat-create-response.json`（创建 chat 返回）
- `data/reports/<report_type>/<date>/logs/coze-poll-log.json`（轮询原始返回）
- `data/reports/<report_type>/<date>/results/coze-report-result.json`（最终结果，含 output_text）

## 4) user message 模板（脚本内置）

模板核心结构：
- 日报：关注 Top 变化 + 厂商对比 + 共性/差异趋势 + 行动建议 + 数据完整性
- 周报：本周 Top 变化 + 厂商对比 + 共性/差异趋势 + 下周建议 + 数据完整性

约束：
- 仅基于输入 JSON
- 优先引用 `change_payload.section_changes` 的 before/after 片段
- 无变化时返回“今日无关键变化”

## 5) 定时任务（每日 9:00 日报，周一 9:00 周报）

使用脚本 `scripts/run-daily-with-report.sh` 可在一次执行中完成：每日监控（产出 daily diff）→ 日报一体化请求；若当天为周一，再跑周维度监控并发起周报一体化请求。

**crontab 示例（上海时区 9:00）：**

```cron
CRON_TZ=Asia/Shanghai
0 9 * * * /bin/bash /opt/vibe_coding-learning/competitive_analysis/scripts/run-daily-with-report.sh >> /opt/vibe_coding-learning/competitive_analysis/data/logs/cron.log 2>&1
```

**环境变量**：脚本会从项目根目录的 `.env` 读取 `COZE_TOKEN`、`COZE_BOT_ID`（若未设置则跳过报告请求，仅跑监控）。可复制 `.env.example` 为 `.env` 并填写真实值。

## 6) 推送到 IM 机器人（Webhook）

报告生成成功后，可将日报/周报正文推送到企业 IM 群里的机器人（通过 Webhook 发消息）。

当前内置协议：**百度 IM groupmsgsend**。请求体结构为：

```json
{
  "message": {
    "header": { "toid": [123456] },
    "body": [{ "type": "MD", "content": "..." }]
  }
}
```

**配置**：在 `.env` 中增加（或 export）：

- `REPORT_WEBHOOK_PROVIDER=baidu_im`
- `REPORT_WEBHOOK_URL=http://apiin.im.baidu.com/api/msg/groupmsgsend?access_token=xxxx`
- `REPORT_WEBHOOK_TOID=123456`（多群支持 `123456,234567` 或 `[123456,234567]`）
- `REPORT_WEBHOOK_MESSAGE_TYPE=MD`（可选：`MD` / `TEXT`，默认 `MD`）

`run-daily-with-report.sh` 在日报/周报请求成功后，会自动调用 `scripts/push-report-to-webhook.js` 推送 `output_text`。

### 6.1 Webhook 模块

- `scripts/webhook/config.js`：统一读取与校验 webhook 配置。
- `scripts/webhook/baidu-im.js`：按百度 IM 协议构造请求体，并在 Markdown 超过 2048 字时自动分段。
- `scripts/webhook/logger.js`：写入 webhook 发送日志（jsonl）。
- `scripts/push-report-to-webhook.js`：主入口脚本，读取 report、发送消息、落日志。

### 6.2 日志位置

- `data/logs/webhook/webhook-YYYY-MM-DD.jsonl`
- 每次发送都会记录：时间、provider、目标群、分段数、HTTP 返回等。

### 6.3 单独测试推送（不跑定时脚本）

```bash
node scripts/push-report-to-webhook.js \
  --result-file data/reports/daily/2026-03-05/results/coze-report-result.json
```

不真实发送，仅测试配置与分段：

```bash
node scripts/push-report-to-webhook.js \
  --result-file data/reports/daily/2026-03-05/results/coze-report-result.json \
  --dry-run true
```

