#!/usr/bin/env node
const fs = require("fs/promises");
const path = require("path");
const https = require("https");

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

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function dateStr() {
  return new Date().toISOString().slice(0, 10);
}

function prevDateOf(d) {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() - 1);
  return x.toISOString().slice(0, 10);
}

function prevDateByType(d, reportType) {
  if (reportType === "weekly") {
    const x = new Date(`${d}T00:00:00Z`);
    x.setUTCDate(x.getUTCDate() - 7);
    return x.toISOString().slice(0, 10);
  }
  return prevDateOf(d);
}

async function readJson(filePath) {
  const raw = await fs.readFile(filePath, "utf8");
  return JSON.parse(raw);
}

function pickDoc(doc, group, provider) {
  return {
    provider,
    group,
    id: doc.id,
    title: doc.title,
    url: doc.url,
    status: doc.status,
    section_text_diff: doc.section_text_diff || { changed: [], added: [], removed: [] },
    section_html_diff: doc.section_html_diff || { changed: [], added: [], removed: [] },
    change_payload: doc.change_payload || null
  };
}

async function loadProviderDiff(provider, reportType, date, maxDocs) {
  const base = path.join(ROOT, "data", "providers", provider, "diff", reportType, date);
  const overview = await readJson(path.join(base, `overview-list-diff-${provider}.json`));
  const interfaces = await readJson(path.join(base, `interfaces-diff-${provider}.json`));

  const changes = [];
  for (const [group, value] of Object.entries(interfaces.by_group || {})) {
    for (const doc of value.docs || []) {
      if (doc.status === "unchanged") continue;
      changes.push(pickDoc(doc, group, provider));
    }
  }

  return {
    overview_summary: overview.summary || {},
    interface_summary: interfaces.summary || {},
    changes: changes.slice(0, maxDocs)
  };
}

function buildUserPrompt({ reportType, date, prevDate, tencent, aliyun }) {
  const input = { date, prev_date: prevDate, tencent, aliyun };
  const reportLabel = reportType === "weekly" ? "周报" : "日报";
  return [
    `你是“产品经理专属竞品文档更新${reportLabel}生成器”。`,
    "核心任务：基于输入 JSON，生成极简、业务化、可执行的报告，便于企业 IM 群快速阅读与决策落地。",
    "",
    "强制输出结构（保持顺序，不可缺段）：",
    "# 💡竞品厂商动态日/周报（1/3）",`>*（${prevDate} -> ${date}）*`,
    "## 🔥值得关注的变化 Top 5",
    "- 按重要性降序。",
    "- 单条格式：",
    "**【厂商】变化点** ",">*关注原因*：XXX ",">*证据*：path+URL。",
    "- 证据中的 URL 必须使用 Markdown 链接格式：[doc_id 或标题](URL)。",
    "- 无变化统一输出：<font color=\"gray\">今日无关键变化</font>。",
    "",
    "## 📌厂商变化明细",
    "- 用有序列表逐条输出：",
    "- **厂商名称** | [doc_id/title](URL) | **<font color=\"green\">added</font>/<font color=\"gray\">changed</font>/<font color=\"red\">removed</font>** ",">*摘要*：XXX。",
    "- 无变化统一输出：<font color=\"gray\">今日无关键变化</font>。",
    "---",
    "# 💡竞品厂商动态日/周报（2/3）",`>*（${prevDate} -> ${date}）*`,
    "## 🔄共性趋势",
    "- 提炼双厂商共同动作、能力方向，简洁不空话。",
    "- 无变化统一输出：<font color=\"gray\">今日无关键变化</font>。",
    "",
    "## 🔀差异趋势",
    "- 分别说明腾讯云、阿里云各自投入重点与差异化动作，重点内容可以用**加粗**、颜色(green/red)区分。",
    "- 无变化统一输出：<font color=\"gray\">今日无关键变化</font>。",
    "",
    reportType === "weekly" ? "## 📈我方下周行动建议" : "## 📈我方行动建议",
    "- 每条必须带明确动作词：**调研** / **对齐** / **跟进** / **验证**。",
    "- 禁止泛泛建议。",
    "",
    "---",
    "# 💡竞品厂商动态日/周报（3/3）",`>*（${prevDate} -> ${date}）*`,
    "## 🔍数据完整性与风险提示",
    "- 必须包含【腾讯云】与【阿里云】两个小节，每节至少 2 条。",
    "- 明确是否存在 missing_snapshot、是否样本不足、是否需要人工复核。",
    "- 无变化统一输出：<font color=\"gray\">今日无关键变化</font>。",
    "",
    "铁律约束：",
    "- 只基于输入 JSON，不要猜测。",
    "- 如果存在 change_payload.section_changes，优先引用 before/after 片段。",
    "- 证据必须可追溯：至少给出 provider + group + doc_id + url；有 section path 则一并给出。",
    "- 如果输入中存在 url 字段，必须使用该 url，不得编造或替换链接。",
    "- 仅允许企业 IM Markdown 子集：`##` 二级标题、**粗体**、`行内代码`、> 引用、<font color=\"green|gray|red\">、有序/无序列表。",
    "- 严禁 Markdown 表格、代码围栏（```）、图片、非 font 标签 HTML。",
    "- 精简表达，总字符数尽量控制在 1900 字以内。通过`---`特殊标识符进行分隔，拆成多个篇幅，标题可改为`💡竞品厂商动态日/周报（1/n）`与`💡竞品厂商动态日/周报（2/n）`与...。",
    "- 保持结构完整：即使无变化，也必须保留全部模块并按规则填充“<font color=\"gray\">今日无关键变化</font>”。",
    "",
    "输入数据（JSON）：",
    JSON.stringify(input, null, 2)
  ].join("\n");
}

function requestJson(method, url, token, body) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const bodyText = body ? JSON.stringify(body) : "";
    const req = https.request(
      {
        method,
        hostname: u.hostname,
        port: u.port || 443,
        path: `${u.pathname}${u.search}`,
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(bodyText, "utf8")
        }
      },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          try {
            resolve({
              statusCode: res.statusCode || 0,
              body: JSON.parse(text)
            });
          } catch (_e) {
            resolve({
              statusCode: res.statusCode || 0,
              body: { raw: text }
            });
          }
        });
      }
    );
    req.on("error", reject);
    if (bodyText) req.write(bodyText);
    req.end();
  });
}

function collectMessages(respBody) {
  const d = respBody?.data;
  if (!d) return [];
  if (Array.isArray(d)) return d;
  if (Array.isArray(d.messages)) return d.messages;
  if (Array.isArray(d.list)) return d.list;
  if (Array.isArray(d.message_list)) return d.message_list;
  return [];
}

function pickLatestAssistantText(messages) {
  const answerMsgs = (messages || []).filter((m) => m && m.type === "answer" && m.role === "assistant");
  if (answerMsgs.length > 0) {
    const latestAnswer = answerMsgs[answerMsgs.length - 1];
    return String(latestAnswer.content || "");
  }

  // 兼容部分返回不带 type=answer 的情况，但排除 verbose/follow_up。
  const fallback = (messages || []).filter((m) => {
    if (!m || m.role !== "assistant") return false;
    if (m.type === "verbose" || m.type === "follow_up") return false;
    return true;
  });
  if (fallback.length === 0) return "";
  const latest = fallback[fallback.length - 1];
  return String(latest.content || "");
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const token = String(args.token || process.env.COZE_TOKEN || "");
  const tokenPost = String(args["token-post"] || process.env.COZE_TOKEN_POST || token);
  const tokenGet = String(args["token-get"] || process.env.COZE_TOKEN_GET || token);
  const botId = String(args["bot-id"] || process.env.COZE_BOT_ID || "");
  const reportType = String(args["report-type"] || "daily");
  if (!["daily", "weekly"].includes(reportType)) {
    throw new Error(`不支持的 report-type: ${reportType}`);
  }
  const userId = String(args["user-id"] || "123");
  const date = String(args.date || dateStr());
  const prevDate = String(args["prev-date"] || prevDateByType(date, reportType));
  const maxDocs = Number(args["max-docs"] || 200);
  const timeoutInput = Number(args["timeout-ms"] || 30000);
  const timeoutMs = Math.min(Math.max(timeoutInput, 1000), 30000);
  const pollMs = Number(args["poll-interval-ms"] || 2500);
  const maxRounds = Math.max(1, Number(args["max-rounds"] || 1));
  const existingConversationId = String(args["conversation-id"] || "");
  const existingChatId = String(args["chat-id"] || "");

  if (!tokenPost) throw new Error("缺少 --token-post/--token 或环境变量 COZE_TOKEN_POST/COZE_TOKEN");
  if (!tokenGet) throw new Error("缺少 --token-get/--token 或环境变量 COZE_TOKEN_GET/COZE_TOKEN");
  if (!botId) throw new Error("缺少 --bot-id 或环境变量 COZE_BOT_ID");

  const reportDir = path.join(ROOT, "data", "reports", reportType, date);
  const requestDir = path.join(reportDir, "requests");
  const logDir = path.join(reportDir, "logs");
  const resultDir = path.join(reportDir, "results");
  await Promise.all([
    fs.mkdir(requestDir, { recursive: true }),
    fs.mkdir(logDir, { recursive: true }),
    fs.mkdir(resultDir, { recursive: true })
  ]);
  const requestPath = path.join(requestDir, "coze-request.json");
  const chatPath = path.join(logDir, "coze-chat-create-response.json");
  let conversationId = existingConversationId;
  let chatId = existingChatId;

  if (!conversationId || !chatId) {
    const [tencent, aliyun] = await Promise.all([
      loadProviderDiff("tencent", reportType, date, maxDocs),
      loadProviderDiff("aliyun", reportType, date, maxDocs)
    ]);

    const requestBody = {
      user_id: userId,
      stream: false,
      additional_messages: [
        {
          role: "user",
          type: "question",
          content_type: "text",
          content: buildUserPrompt({ reportType, date, prevDate, tencent, aliyun })
        }
      ],
      auto_save_history: true,
      bot_id: botId
    };
    await fs.writeFile(requestPath, JSON.stringify(requestBody, null, 2), "utf8");

    const chatResp = await requestJson("POST", "https://api.coze.cn/v3/chat?", tokenPost, requestBody);
    await fs.writeFile(chatPath, JSON.stringify(chatResp.body, null, 2), "utf8");

    const code = Number(chatResp.body?.code ?? -1);
    if (chatResp.statusCode !== 200 || code !== 0) {
      throw new Error(`创建 chat 失败: http=${chatResp.statusCode} code=${code} msg=${chatResp.body?.msg || ""}`);
    }
    conversationId = String(chatResp.body?.data?.conversation_id || "");
    chatId = String(chatResp.body?.data?.id || "");
    if (!conversationId || !chatId) {
      throw new Error("创建 chat 成功但缺少 conversation_id/chat_id");
    }
  }

  const pollRaw = [];
  let finalText = "";
  let roundsUsed = 0;
  for (let round = 1; round <= maxRounds && !finalText; round += 1) {
    roundsUsed = round;
    const startedAt = Date.now();
    while (Date.now() - startedAt < timeoutMs) {
      const listUrl = `https://api.coze.cn/v3/chat/message/list?conversation_id=${encodeURIComponent(conversationId)}&chat_id=${encodeURIComponent(chatId)}&`;
      const listResp = await requestJson("GET", listUrl, tokenGet, null);
      pollRaw.push({
        at: new Date().toISOString(),
        round,
        statusCode: listResp.statusCode,
        body: listResp.body
      });

      const messages = collectMessages(listResp.body);
      const assistantText = pickLatestAssistantText(messages);
      if (assistantText) {
        finalText = assistantText;
        break;
      }
      const remain = timeoutMs - (Date.now() - startedAt);
      if (remain <= 0) break;
      await sleep(Math.min(pollMs, remain));
    }

    // 边界兜底：在当前轮超时点再补拉一次，尽量避免“刚生成就错过”的情况。
    if (!finalText) {
      const lastUrl = `https://api.coze.cn/v3/chat/message/list?conversation_id=${encodeURIComponent(conversationId)}&chat_id=${encodeURIComponent(chatId)}&`;
      const lastResp = await requestJson("GET", lastUrl, tokenGet, null);
      pollRaw.push({
        at: new Date().toISOString(),
        round,
        statusCode: lastResp.statusCode,
        body: lastResp.body
      });
      const lastMessages = collectMessages(lastResp.body);
      const lastText = pickLatestAssistantText(lastMessages);
      if (lastText) finalText = lastText;
    }

    if (!finalText && round < maxRounds) {
      await sleep(1000);
    }
  }

  const pollPath = path.join(logDir, "coze-poll-log.json");
  await fs.writeFile(pollPath, JSON.stringify(pollRaw, null, 2), "utf8");

  const result = {
    date,
    prev_date: prevDate,
    conversation_id: conversationId,
    chat_id: chatId,
    timeout_ms: timeoutMs,
    max_rounds: maxRounds,
    rounds_used: roundsUsed,
    poll_count: pollRaw.length,
    done: Boolean(finalText),
    output_text: finalText,
    ...(finalText
      ? {}
      : {
          resume_command:
            `node scripts/run-coze-report.js --date ${date} --bot-id ${botId} --token \"$COZE_TOKEN\" ` +
            `--report-type ${reportType} --conversation-id ${conversationId} --chat-id ${chatId} --timeout-ms ${timeoutMs} --poll-interval-ms ${pollMs}`
        })
  };
  const resultPath = path.join(resultDir, "coze-report-result.json");
  await fs.writeFile(resultPath, JSON.stringify(result, null, 2), "utf8");

  console.log(
    JSON.stringify(
      {
        step: "run-coze-report",
        report_type: reportType,
        date,
        prev_date: prevDate,
        done: result.done,
        poll_only: Boolean(existingConversationId && existingChatId),
        request_file: requestPath,
        create_chat_response_file: chatPath,
        poll_file: pollPath,
        result_file: resultPath,
        conversation_id: conversationId,
        chat_id: chatId
      },
      null,
      2
    )
  );
}

main().catch((e) => {
  console.error(`[ERROR] ${e.message}`);
  process.exit(1);
});

