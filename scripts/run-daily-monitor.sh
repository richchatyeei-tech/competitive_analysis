#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NODE_BIN="${NODE_BIN:-node}"

# 默认按本地时区日期运行；可通过环境变量覆盖用于回放/测试。
DATE_VALUE="${DATE_OVERRIDE:-$(date +%F)}"
PREV_DATE_VALUE="${PREV_DATE_OVERRIDE:-$(date -d "${DATE_VALUE} -1 day" +%F)}"
PROVIDERS="${PROVIDERS:-tencent aliyun}"
LIMIT_VALUE="${LIMIT:-}"

LOG_DIR="${ROOT_DIR}/data/logs"
mkdir -p "${LOG_DIR}"
LOG_FILE="${LOG_DIR}/daily-monitor-${DATE_VALUE}.log"

run_provider() {
  local provider="$1"
  local cmd=("${NODE_BIN}" "${ROOT_DIR}/scripts/run-monitor-v2.js" "--provider" "${provider}" "--date" "${DATE_VALUE}" "--prev-date" "${PREV_DATE_VALUE}")
  if [[ -n "${LIMIT_VALUE}" ]]; then
    cmd+=("--limit" "${LIMIT_VALUE}")
  fi

  echo "[INFO] provider=${provider} date=${DATE_VALUE} prev_date=${PREV_DATE_VALUE} start=$(date +%FT%T%z)"
  "${cmd[@]}"
  echo "[INFO] provider=${provider} done=$(date +%FT%T%z)"
}

{
  echo "[INFO] daily-monitor start=$(date +%FT%T%z)"
  for provider in ${PROVIDERS}; do
    run_provider "${provider}"
  done
  echo "[INFO] daily-monitor success end=$(date +%FT%T%z)"
} | tee -a "${LOG_FILE}"

