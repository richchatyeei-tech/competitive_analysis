#!/usr/bin/env node
/**
 * 将 report 结果推送到 Webhook（当前默认支持 baidu_im groupmsgsend 协议）。
 * 依赖：
 * - REPORT_WEBHOOK_URL
 * - REPORT_WEBHOOK_TOID（例如 123456 或 [123456,234567]）
 * 行为：
 * - 当 MESSAGE_TYPE=MD 时，按独立行 `---` 进行分段并顺序发送。
 * - 当 MESSAGE_TYPE=TEXT 时，不按 `---` 切分。
 */
const fs = require("fs/promises");
const path = require("path");
const https = require("https");
const http = require("http");
const { resolveWebhookConfig } = require("./webhook/config");
const { appendWebhookLog } = require("./webhook/logger");
const { buildBaiduImMessages } = require("./webhook/baidu-im");

const ROOT = path.resolve(__dirname, "..");

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (!a.startsWith("--")) continue;
    const k = a.slice(2);
    const v = argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[++i] : true;
    out[k] = v;
  }
  return out;
}

function safeUrl(url) {
  try {
    const u = new URL(url);
    if (u.searchParams.has("access_token")) {
      u.searchParams.set("access_token", "***");
    }
    return u.toString();
  } catch {
    return url;
  }
}

function request(url, body) {
  const u = new URL(url);
  const lib = u.protocol === "https:" ? https : http;
  const bodyStr = JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = lib.request(
      url,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(bodyStr, "utf8")
        }
      },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const raw = Buffer.concat(chunks).toString("utf8");
          let data;
          try {
            data = JSON.parse(raw);
          } catch {
            data = { raw };
          }
          resolve({ statusCode: res.statusCode || 0, body: data });
        });
      }
    );
    req.on("error", reject);
    req.write(bodyStr, "utf8");
    req.end();
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const dryRun = String(args["dry-run"] || "false") === "true";
  const resultFile = String(args["result-file"] || "");
  if (!resultFile) {
    throw new Error("缺少 --result-file");
  }

  const resultPath = path.isAbsolute(resultFile) ? resultFile : path.join(ROOT, resultFile);
  const result = JSON.parse(await fs.readFile(resultPath, "utf8"));
  if (!result.done || !result.output_text) {
    console.log("[SKIP] 报告未完成或无 output_text，不推送");
    return;
  }

  const reportType = resultPath.includes("/weekly/") ? "weekly" : "daily";
  const date = result.date || path.basename(path.dirname(path.dirname(path.dirname(resultPath))));
  const title = reportType === "weekly" ? `竞品周报 ${date}` : `竞品日报 ${date}`;
  const finalText = `【${title}】\n\n${result.output_text}`;

  const cfg = resolveWebhookConfig({ args, env: process.env, rootDir: ROOT });
  if (!cfg.url) throw new Error("缺少 REPORT_WEBHOOK_URL 或 --webhook-url");
  if (!cfg.toid.length) throw new Error("缺少 REPORT_WEBHOOK_TOID 或 --toid（必须是数字数组）");
  if (cfg.provider !== "baidu_im") {
    throw new Error(`当前仅支持 provider=baidu_im，收到: ${cfg.provider}`);
  }

  const messages = buildBaiduImMessages({
    toid: cfg.toid,
    content: finalText,
    messageType: cfg.messageType,
    maxContentLength: cfg.maxContentLength
  });

  if (dryRun) {
    const logFile = await appendWebhookLog(cfg.logDir, {
      step: "push-report-to-webhook",
      mode: "dry-run",
      provider: cfg.provider,
      webhook: safeUrl(cfg.url),
      toid: cfg.toid,
      chunks: messages.length,
      report_type: reportType,
      date
    });
    console.log(
      JSON.stringify({
        step: "push-report-to-webhook",
        ok: true,
        dry_run: true,
        provider: cfg.provider,
        report_type: reportType,
        date,
        chunks: messages.length,
        log_file: logFile
      })
    );
    return;
  }

  const responses = [];
  for (let i = 0; i < messages.length; i += 1) {
    let resp;
    try {
      resp = await request(cfg.url, messages[i]);
    } catch (err) {
      const logFile = await appendWebhookLog(cfg.logDir, {
        step: "push-report-to-webhook",
        ok: false,
        provider: cfg.provider,
        webhook: safeUrl(cfg.url),
        toid: cfg.toid,
        chunk: i + 1,
        chunks: messages.length,
        network_error: String(err && err.message ? err.message : err)
      });
      throw new Error(`Webhook 网络请求失败: ${err.message}，日志: ${logFile}`);
    }
    responses.push({ idx: i + 1, statusCode: resp.statusCode, body: resp.body });
    if (resp.statusCode < 200 || resp.statusCode >= 300) {
      const logFile = await appendWebhookLog(cfg.logDir, {
        step: "push-report-to-webhook",
        ok: false,
        provider: cfg.provider,
        webhook: safeUrl(cfg.url),
        toid: cfg.toid,
        chunk: i + 1,
        chunks: messages.length,
        status_code: resp.statusCode,
        response: resp.body
      });
      throw new Error(`Webhook 返回异常: HTTP ${resp.statusCode}，日志: ${logFile}`);
    }
  }

  const logFile = await appendWebhookLog(cfg.logDir, {
    step: "push-report-to-webhook",
    ok: true,
    provider: cfg.provider,
    webhook: safeUrl(cfg.url),
    toid: cfg.toid,
    chunks: messages.length,
    report_type: reportType,
    date,
    responses
  });
  console.log(
    JSON.stringify({
      step: "push-report-to-webhook",
      ok: true,
      provider: cfg.provider,
      report_type: reportType,
      date,
      chunks: messages.length,
      log_file: logFile
    })
  );
}

main().catch((e) => {
  console.error(`[ERROR] ${e.message}`);
  process.exit(1);
});
