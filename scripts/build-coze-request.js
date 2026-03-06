#!/usr/bin/env node
const fs = require("fs/promises");
const path = require("path");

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

function todayStr() {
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

function pickDoc(doc, group) {
  return {
    provider: "",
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

  const rows = [];
  const groups = interfaces.by_group || {};
  for (const [group, g] of Object.entries(groups)) {
    for (const d of g.docs || []) {
      if (d.status === "unchanged") continue;
      const row = pickDoc(d, group);
      row.provider = provider;
      rows.push(row);
    }
  }

  return {
    provider,
    overview_summary: overview.summary || {},
    interface_summary: interfaces.summary || {},
    changes: rows.slice(0, maxDocs)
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

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const reportType = String(args["report-type"] || "daily");
  if (!["daily", "weekly"].includes(reportType)) {
    throw new Error(`不支持的 report-type: ${reportType}`);
  }
  const date = String(args.date || todayStr());
  const prevDate = String(args["prev-date"] || prevDateByType(date, reportType));
  const botId = String(args["bot-id"] || "");
  const userId = String(args["user-id"] || "123");
  const maxDocs = Number(args["max-docs"] || 200);

  if (!botId) {
    throw new Error("缺少 --bot-id");
  }

  const [tencent, aliyun] = await Promise.all([
    loadProviderDiff("tencent", reportType, date, maxDocs),
    loadProviderDiff("aliyun", reportType, date, maxDocs)
  ]);

  const requestBody = {
    bot_id: botId,
    user_id: userId,
    stream: false,
    additional_messages: [
      {
        role: "user",
        type: "question",
        content_type: "text",
        content: buildUserPrompt({ reportType, date, prevDate, tencent, aliyun })
      }
    ]
  };

  const outputPath = String(
    args.output ||
      path.join(ROOT, "data", "reports", reportType, date, "templates", "coze-request-template.json")
  );
  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  await fs.writeFile(outputPath, JSON.stringify(requestBody, null, 2), "utf8");

  console.log(
    JSON.stringify(
      {
        step: "build-coze-request",
        report_type: reportType,
        date,
        prev_date: prevDate,
        output: outputPath,
        tencent_changes: tencent.changes.length,
        aliyun_changes: aliyun.changes.length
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

