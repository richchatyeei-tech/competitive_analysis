function splitByLength(text, maxLen) {
  const chunks = [];
  let i = 0;
  while (i < text.length) {
    chunks.push(text.slice(i, i + maxLen));
    i += maxLen;
  }
  return chunks.length ? chunks : [""];
}

function splitMdBySeparator(content) {
  const raw = String(content || "");
  // 仅在独立行出现 --- 时切分，保持发送顺序。
  const parts = raw
    .split(/\r?\n\s*---\s*\r?\n/g)
    .map((x) => x.trim())
    .filter(Boolean);
  return parts.length ? parts : [raw.trim()].filter(Boolean);
}

function buildBaiduImMessages({ toid, content, messageType = "MD", maxContentLength = 2048 }) {
  const safeMax = Math.max(200, Math.min(2048, Number(maxContentLength) || 2048));
  const type = String(messageType || "MD").toUpperCase();
  const blocks = type === "MD" ? splitMdBySeparator(content) : [String(content || "")];
  const chunks = [];

  for (const block of blocks) {
    const pieces = splitByLength(block, safeMax);
    chunks.push(...pieces);
  }

  return chunks.map((chunk) => {
    return {
      message: {
        header: {
          toid
        },
        body: [
          {
            type,
            content: chunk
          }
        ]
      }
    };
  });
}

module.exports = {
  buildBaiduImMessages
};
