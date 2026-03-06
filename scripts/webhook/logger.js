const fs = require("fs/promises");
const path = require("path");

function dateStr() {
  return new Date().toISOString().slice(0, 10);
}

async function appendWebhookLog(logDir, entry) {
  await fs.mkdir(logDir, { recursive: true });
  const filePath = path.join(logDir, `webhook-${dateStr()}.jsonl`);
  const line = JSON.stringify({ at: new Date().toISOString(), ...entry }) + "\n";
  await fs.appendFile(filePath, line, "utf8");
  return filePath;
}

module.exports = {
  appendWebhookLog
};
