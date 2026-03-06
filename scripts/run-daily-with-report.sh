#!/usr/bin/env bash
# 每天 9:00 执行：先跑每日监控（产出 daily diff），再请求 Coze 生成日报；
# 若当天为周一，额外跑周维度监控并请求 Coze 生成周报。
# 依赖环境变量 COZE_TOKEN、COZE_BOT_ID（或项目根目录 .env 内同名变量）。
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

# 加载 .env（若存在），便于 cron 下使用 COZE_TOKEN / COZE_BOT_ID
if [[ -f "$ROOT_DIR/.env" ]]; then
  set -a
  # shellcheck source=/dev/null
  . "$ROOT_DIR/.env"
  set +a
fi

NODE_BIN="${NODE_BIN:-node}"
DATE_VALUE="${DATE_OVERRIDE:-$(date +%F)}"
LOG_DIR="${ROOT_DIR}/data/logs"
REPORT_LOG="${LOG_DIR}/daily-with-report-${DATE_VALUE}.log"

mkdir -p "$LOG_DIR"

log() { echo "[$(date +%FT%T%z)] $*" | tee -a "$REPORT_LOG"; }

log "run-daily-with-report start date=${DATE_VALUE}"

# 1) 每日监控（产出 daily diff）
log "step 1: run daily monitor"
export DATE_OVERRIDE="$DATE_VALUE"
/bin/bash "$ROOT_DIR/scripts/run-daily-monitor.sh" 2>&1 | tee -a "$REPORT_LOG"

# 2) 日报一体化请求（需 COZE_TOKEN、COZE_BOT_ID）
if [[ -z "${COZE_TOKEN:-}" ]] || [[ -z "${COZE_BOT_ID:-}" ]]; then
  log "skip daily report: COZE_TOKEN or COZE_BOT_ID not set"
else
  log "step 2: run daily coze report (max ~60s)"
  if "$NODE_BIN" "$ROOT_DIR/scripts/run-coze-report.js" \
    --report-type daily \
    --date "$DATE_VALUE" \
    --timeout-ms 30000 \
    --max-rounds 2 \
    >> "$REPORT_LOG" 2>&1; then
    log "daily report request done"
    if [[ -n "${REPORT_WEBHOOK_URL:-}" ]]; then
      log "push daily report to webhook"
      "$NODE_BIN" "$ROOT_DIR/scripts/push-report-to-webhook.js" \
        --result-file "$ROOT_DIR/data/reports/daily/$DATE_VALUE/results/coze-report-result.json" \
        >> "$REPORT_LOG" 2>&1 || log "push daily report to webhook failed"
    fi
  else
    log "daily report request failed (see $REPORT_LOG)"
  fi
fi

# 3) 周一：周维度监控 + 周报一体化请求
if [[ "$(date +%u)" = "1" ]]; then
  log "step 3: Monday — run weekly monitor for both providers"
  PREV_WEEK="${PREV_DATE_OVERRIDE:-$(date -d "${DATE_VALUE} -7 days" +%F)}"
  for provider in tencent aliyun; do
    log "  weekly monitor provider=$provider"
    "$NODE_BIN" "$ROOT_DIR/scripts/run-monitor-v2.js" \
      --provider "$provider" \
      --report-type weekly \
      --date "$DATE_VALUE" \
      --prev-date "$PREV_WEEK" \
      >> "$REPORT_LOG" 2>&1 || log "  weekly monitor $provider failed"
  done

  if [[ -n "${COZE_TOKEN:-}" ]] && [[ -n "${COZE_BOT_ID:-}" ]]; then
    log "step 4: run weekly coze report (max ~60s)"
    if "$NODE_BIN" "$ROOT_DIR/scripts/run-coze-report.js" \
      --report-type weekly \
      --date "$DATE_VALUE" \
      --timeout-ms 30000 \
      --max-rounds 2 \
      >> "$REPORT_LOG" 2>&1; then
      log "weekly report request done"
      if [[ -n "${REPORT_WEBHOOK_URL:-}" ]]; then
        log "push weekly report to webhook"
        "$NODE_BIN" "$ROOT_DIR/scripts/push-report-to-webhook.js" \
          --result-file "$ROOT_DIR/data/reports/weekly/$DATE_VALUE/results/coze-report-result.json" \
          >> "$REPORT_LOG" 2>&1 || log "push weekly report to webhook failed"
      fi
    else
      log "weekly report request failed (see $REPORT_LOG)"
    fi
  else
    log "skip weekly report: COZE_TOKEN or COZE_BOT_ID not set"
  fi
else
  log "step 3: not Monday, skip weekly"
fi

log "run-daily-with-report end"
