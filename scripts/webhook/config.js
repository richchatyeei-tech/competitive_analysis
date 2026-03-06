const path = require("path");

function parseToid(raw) {
  const input = String(raw || "").trim();
  if (!input) return [];

  let values = [];
  if (input.startsWith("[")) {
    try {
      const arr = JSON.parse(input);
      if (Array.isArray(arr)) values = arr;
    } catch (_e) {
      values = [];
    }
  } else {
    values = input.split(",").map((x) => x.trim()).filter(Boolean);
  }

  return values
    .map((v) => Number(v))
    .filter((v) => Number.isFinite(v) && Number.isInteger(v) && v > 0);
}

function resolveWebhookConfig({ args = {}, env = process.env, rootDir }) {
  const provider = String(
    args.provider ||
      args.platform ||
      env.REPORT_WEBHOOK_PROVIDER ||
      env.REPORT_WEBHOOK_PLATFORM ||
      "baidu_im"
  ).toLowerCase();
  const url = String(args["webhook-url"] || env.REPORT_WEBHOOK_URL || "");
  const toid = parseToid(args.toid || env.REPORT_WEBHOOK_TOID || "");
  const messageType = String(args["message-type"] || env.REPORT_WEBHOOK_MESSAGE_TYPE || "MD").toUpperCase();
  const maxContentLength = Math.max(
    200,
    Number(args["max-content-length"] || env.REPORT_WEBHOOK_MAX_CONTENT_LENGTH || 2048)
  );
  const logDir = String(env.REPORT_WEBHOOK_LOG_DIR || path.join(rootDir, "data", "logs", "webhook"));

  return {
    provider,
    url,
    toid,
    messageType,
    maxContentLength,
    logDir
  };
}

module.exports = {
  parseToid,
  resolveWebhookConfig
};
