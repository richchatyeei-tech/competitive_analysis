/**
 * 多厂商统一监控入口（v2）
 *
 * 用法：
 * node scripts/run-monitor-v2.js --provider tencent --report-type daily --date 2026-02-28 --prev-date 2026-02-27
 * node scripts/run-monitor-v2.js --provider tencent --report-type weekly --date 2026-02-28 --prev-date 2026-02-21
 * node scripts/run-monitor-v2.js --provider aliyun --report-type daily --date 2026-02-28 --limit 20
 */
const fs = require("fs/promises");
const path = require("path");
const https = require("https");
const http = require("http");
const zlib = require("zlib");
const crypto = require("crypto");
const cheerio = require("cheerio");
const yaml = require("js-yaml");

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

function dateStr() {
  return new Date().toISOString().slice(0, 10);
}

function prevDateOf(d) {
  const x = new Date(d + "T00:00:00Z");
  x.setUTCDate(x.getUTCDate() - 1);
  return x.toISOString().slice(0, 10);
}

function prevDateByType(d, reportType) {
  if (reportType === "weekly") {
    const x = new Date(d + "T00:00:00Z");
    x.setUTCDate(x.getUTCDate() - 7);
    return x.toISOString().slice(0, 10);
  }
  return prevDateOf(d);
}

function decodeBuffer(buffer, contentEncoding = "") {
  const encoding = String(contentEncoding || "").toLowerCase();
  try {
    if (encoding.includes("br")) return zlib.brotliDecompressSync(buffer).toString("utf8");
    if (encoding.includes("gzip")) return zlib.gunzipSync(buffer).toString("utf8");
    if (encoding.includes("deflate")) return zlib.inflateSync(buffer).toString("utf8");
    return buffer.toString("utf8");
  } catch (_e) {
    return buffer.toString("utf8");
  }
}

function requestUrl(url, redirectCount = 0) {
  return new Promise((resolve, reject) => {
    const client = url.startsWith("https") ? https : http;
    const req = client.get(
      url,
      {
        headers: {
          "User-Agent": "competitive-analysis-bot/0.2 (+provider-adapter)",
          Accept: "text/html,application/xhtml+xml"
        }
      },
      (res) => {
        const statusCode = res.statusCode || 0;
        const location = res.headers.location;
        if (statusCode >= 300 && statusCode < 400 && location && redirectCount < 5) {
          const redirectUrl = new URL(location, url).toString();
          res.resume();
          resolve(requestUrl(redirectUrl, redirectCount + 1));
          return;
        }
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          const rawBuffer = Buffer.concat(chunks);
          resolve({
            statusCode,
            headers: res.headers,
            body: decodeBuffer(rawBuffer, res.headers["content-encoding"]),
            finalUrl: url
          });
        });
      }
    );
    req.on("error", reject);
  });
}

function normalizeText(text) {
  return (text || "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
}

function sha256(input) {
  return crypto.createHash("sha256").update(input || "", "utf8").digest("hex");
}

function providerDataRoot(provider) {
  return path.join(ROOT, "data", "providers", provider);
}

function tencentIdFromUrl(url) {
  const m = String(url || "").match(/\/document\/product\/866\/(\d+)/);
  return m ? `866-${m[1]}` : null;
}

function aliyunIdFromUrl(url) {
  try {
    const u = new URL(String(url || ""));
    const seg = (u.pathname.split("/").filter(Boolean).pop() || "").toLowerCase();
    return seg ? `aliyun-${seg}` : null;
  } catch (_e) {
    return null;
  }
}

function toAbsolute(href, baseUrl) {
  try {
    return new URL(href, baseUrl).toString();
  } catch (_e) {
    return "";
  }
}

function matchApiUrl(provider, url) {
  const u = String(url || "");
  if (provider === "tencent") return /\/document\/(api|product)\/866\/\d+/.test(u);
  if (provider === "aliyun") return /\/developer-reference\/api-ocr-api-2021-07-07-[a-z0-9-]+/.test(u);
  return false;
}

function parseHierarchy(provider, overviewHtml, overviewUrl) {
  const $ = cheerio.load(overviewHtml);
  let level2 = {};

  if (provider === "tencent") {
    const main = $(".J-mainDetail").first().length ? $(".J-mainDetail").first() : $("body");
    main.find("script,style,noscript").remove();
    const h2List = main.find("h2").toArray();
    for (const h2 of h2List) {
      const heading = normalizeText($(h2).text());
      if (!heading || heading === "本页目录：") continue;
      const block = $(h2).nextUntil("h2");
      const links = block.find("a[href]").toArray();
      const seen = new Set();
      const leaves = [];
      for (const a of links) {
        const href = $(a).attr("href") || "";
        const abs = toAbsolute(href, overviewUrl);
        if (!/\/document\/(api|product)\/866\/\d+/.test(abs)) continue;
        const m = abs.match(/\/document\/(?:api|product)\/866\/(\d+)/);
        const id = m ? `866-${m[1]}` : null;
        if (!id || seen.has(id)) continue;
        seen.add(id);
        leaves.push({ id, title: normalizeText($(a).text()) || id, url: abs.replace("/document/api/", "/document/product/") });
      }
      if (leaves.length > 0) level2[heading] = leaves;
    }
  } else {
    const mainCandidates = [".content-wrapper", ".article-content", "article", "main", "body"];
    let main = $("body");
    for (const sel of mainCandidates) {
      const el = $(sel).first();
      if (el && el.length) {
        main = el;
        break;
      }
    }
    main.find("script,style,noscript").remove();
    const h2List = main.find("h2").toArray();
    for (const h2 of h2List) {
      const heading = normalizeText($(h2).text());
      if (!heading || heading === "本页目录：") continue;
      const block = $(h2).nextUntil("h2");
      const links = block.find("a[href]").toArray();
      const seen = new Set();
      const leaves = [];
      for (const a of links) {
        const href = $(a).attr("href") || "";
        const abs = toAbsolute(href, overviewUrl);
        if (!matchApiUrl(provider, abs)) continue;
        const id = aliyunIdFromUrl(abs);
        if (!id || seen.has(id)) continue;
        seen.add(id);
        leaves.push({ id, title: normalizeText($(a).text()) || id, url: abs });
      }
      if (leaves.length > 0) level2[heading] = leaves;
    }
  }

  return {
    level1: provider === "tencent" ? "服务端API文档" : "API目录",
    level2_groups: level2,
    built_at: new Date().toISOString(),
    source_page: overviewUrl
  };
}

function buildTargets(cfg, hierarchy, limit) {
  const urls = new Set();
  for (const u of cfg.section_doc_urls || []) urls.add(u);
  const groups = hierarchy.level2_groups || {};
  const include = (cfg.included_level2_groups || []).length > 0 ? cfg.included_level2_groups : Object.keys(groups);
  for (const g of include) {
    for (const item of groups[g] || []) urls.add(item.url);
  }
  let list = [...urls];
  list.sort();
  if (Number.isFinite(limit) && limit > 0) list = list.slice(0, limit);
  return list;
}

function resolveMainContainer($) {
  const candidates = [
    "#docArticleContent",
    "#doc-slate-root",
    ".doc-article-content",
    ".J-mainDetail",
    ".article-content",
    "article",
    "main",
    "body"
  ];
  for (const sel of candidates) {
    const el = $(sel).first();
    if (el && el.length) return el;
  }
  return $("body");
}

function sanitizeHtml(html) {
  if (!html || typeof html !== "string") return "";
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, "")
    .trim();
}

function cleanFromHtml(html, url, id, snapshotDate) {
  const $ = cheerio.load(html);
  const title = normalizeText($("h1").first().text()) || normalizeText($("title").text());
  const bodyText = normalizeText($("body").text());
  const m = bodyText.match(/最近更新(?:时间)?[:：]\s*([0-9]{4}-[0-9]{2}-[0-9]{2}\s+[0-9]{2}:[0-9]{2}:[0-9]{2})/);
  const lastUpdated = m ? normalizeText(m[1]) : "";

  const main = resolveMainContainer($);
  main.find("script,style,noscript,svg,header,footer").remove();
  const headings = main.find("h2,h3").toArray();

  const sections = [];
  const toc = [];
  let currentH2 = "";

  for (const h of headings) {
    const $h = $(h);
    const tag = (h.tagName || "").toLowerCase();
    const heading = normalizeText($h.text());
    if (!heading || heading === "本页目录：") continue;
    if (tag === "h2") currentH2 = heading;
    const p = tag === "h3" && currentH2 ? `${currentH2}>${heading}` : heading;
    const block = $h.nextUntil("h2,h3");
    const sectionText = normalizeText(block.text());
    let htmlBlock = "";
    block.each((_, el) => { htmlBlock += $.html(el); });
    sections.push({
      level: tag,
      heading,
      path: p,
      text: sectionText,
      html: sanitizeHtml(htmlBlock)
    });
    toc.push(p);
  }

  if (sections.length === 0) {
    const only = normalizeText(main.text()) || bodyText;
    sections.push({ level: "body", heading: "正文", path: "正文", text: only, html: sanitizeHtml(main.html()) });
    toc.push("正文");
  }

  return {
    id,
    url,
    snapshot_date: snapshotDate,
    title,
    last_updated: lastUpdated,
    toc,
    sections,
    stats: { toc_count: toc.length, section_count: sections.length }
  };
}

function normalizeClean(clean) {
  const sections = (clean.sections || []).map((s) => ({
    path: normalizeText(s.path),
    text: normalizeText(s.text),
    html: typeof s.html === "string" ? s.html.trim() : ""
  }));
  const normalized = {
    id: clean.id,
    url: clean.url,
    snapshot_date: clean.snapshot_date,
    title: normalizeText(clean.title),
    last_updated: normalizeText(clean.last_updated),
    toc: (clean.toc || []).map(normalizeText).filter(Boolean),
    sections
  };

  const sectionHashes = {};
  const sectionHtmlHashes = {};
  for (const s of sections) {
    sectionHashes[s.path] = sha256(s.text);
    if (s.html) sectionHtmlHashes[s.path] = sha256(s.html.replace(/\s+/g, " ").trim());
  }
  normalized.section_hashes = sectionHashes;
  if (Object.keys(sectionHtmlHashes).length > 0) normalized.section_html_hashes = sectionHtmlHashes;
  normalized.page_hash = sha256(JSON.stringify({
    title: normalized.title,
    last_updated: normalized.last_updated,
    toc: normalized.toc,
    sections: normalized.sections
  }));
  return normalized;
}

function diffMap(currMap, prevMap) {
  const added = [];
  const removed = [];
  const changed = [];
  for (const [k, v] of Object.entries(currMap || {})) {
    if (!(k in (prevMap || {}))) added.push(k);
    else if (prevMap[k] !== v) changed.push(k);
  }
  for (const k of Object.keys(prevMap || {})) {
    if (!(k in (currMap || {}))) removed.push(k);
  }
  return { changed, added, removed };
}

function sectionMapByPath(norm) {
  const out = {};
  for (const s of norm?.sections || []) {
    if (s?.path) out[s.path] = s;
  }
  return out;
}

function snippet(text, maxLen = 260) {
  const t = normalizeText(String(text || ""));
  if (!t) return "";
  return t.length > maxLen ? t.slice(0, maxLen) + "..." : t;
}

function pickChangeType(path, textDiff, htmlDiff) {
  if ((textDiff.changed || []).includes(path) || (htmlDiff.changed || []).includes(path)) return "changed";
  if ((textDiff.added || []).includes(path) || (htmlDiff.added || []).includes(path)) return "added";
  if ((textDiff.removed || []).includes(path) || (htmlDiff.removed || []).includes(path)) return "removed";
  return "changed";
}

function buildChangePayload(currNorm, prevNorm, textDiff, htmlDiff) {
  const currSecMap = sectionMapByPath(currNorm);
  const prevSecMap = sectionMapByPath(prevNorm);
  const paths = new Set([
    ...(textDiff.changed || []),
    ...(textDiff.added || []),
    ...(textDiff.removed || []),
    ...(htmlDiff.changed || []),
    ...(htmlDiff.added || []),
    ...(htmlDiff.removed || [])
  ]);
  const section_changes = [];
  for (const p of paths) {
    const c = currSecMap[p] || {};
    const v = prevSecMap[p] || {};
    section_changes.push({
      path: p,
      change_type: pickChangeType(p, textDiff, htmlDiff),
      text_before_snippet: snippet(v.text),
      text_after_snippet: snippet(c.text),
      html_before_snippet: snippet(v.html),
      html_after_snippet: snippet(c.html)
    });
  }
  return { section_changes };
}

async function readJsonSafe(filePath) {
  try {
    const raw = await fs.readFile(filePath, "utf8");
    return JSON.parse(raw);
  } catch (_e) {
    return null;
  }
}

async function ensureDir(dirPath) {
  await fs.mkdir(dirPath, { recursive: true });
}

async function run() {
  const args = parseArgs(process.argv.slice(2));
  const provider = String(args.provider || "tencent");
  const reportType = String(args["report-type"] || "daily");
  if (!["daily", "weekly"].includes(reportType)) {
    throw new Error(`不支持的 report-type: ${reportType}`);
  }
  const date = String(args.date || dateStr());
  const prevDate = String(args["prev-date"] || prevDateByType(date, reportType));
  const limit = args.limit ? parseInt(String(args.limit), 10) : 0;

  const cfgPath = path.join(ROOT, "config", "providers", `${provider}.yaml`);
  const cfgRaw = await fs.readFile(cfgPath, "utf8");
  const cfg = yaml.load(cfgRaw);
  if (!cfg?.overview_url) throw new Error(`无效 provider 配置: ${cfgPath}`);

  const base = providerDataRoot(provider);
  const rawBase = path.join(base, "raw", date);
  const cleanBase = path.join(base, "clean", date);
  const discoveredBase = path.join(base, "discovered");
  const diffBase = path.join(base, "diff", reportType, date);
  await Promise.all([ensureDir(rawBase), ensureDir(cleanBase), ensureDir(discoveredBase), ensureDir(diffBase)]);

  // 1) 抓 overview + 构 hierarchy（并写历史）
  const ov = await requestUrl(cfg.overview_url);
  if (ov.statusCode < 200 || ov.statusCode >= 300) {
    throw new Error(`overview 抓取失败 ${cfg.overview_url} HTTP ${ov.statusCode}`);
  }
  const ovId = provider === "tencent" ? (tencentIdFromUrl(cfg.overview_url) || "overview") : (aliyunIdFromUrl(cfg.overview_url) || "overview");
  const ovRawDir = path.join(rawBase, ovId);
  await ensureDir(ovRawDir);
  await fs.writeFile(path.join(ovRawDir, "raw.html"), ov.body, "utf8");
  await fs.writeFile(path.join(ovRawDir, "meta.json"), JSON.stringify({
    id: ovId,
    url: cfg.overview_url,
    snapshot_date: date,
    fetched_at: new Date().toISOString(),
    http_status: ov.statusCode,
    bytes: Buffer.byteLength(ov.body, "utf8")
  }, null, 2), "utf8");

  const hierarchy = parseHierarchy(provider, ov.body, cfg.overview_url);
  hierarchy.source_date = date;
  const historyDir = path.join(discoveredBase, "history");
  await ensureDir(historyDir);
  const hierarchyLatestPath = path.join(discoveredBase, `hierarchy-${provider}.json`);
  const hierarchyDatedPath = path.join(historyDir, `hierarchy-${provider}-${date}.json`);
  const hierarchyJson = JSON.stringify(hierarchy, null, 2);
  await fs.writeFile(hierarchyLatestPath, hierarchyJson, "utf8");
  await fs.writeFile(hierarchyDatedPath, hierarchyJson, "utf8");

  // 2) 构 targets
  const targetUrls = buildTargets(cfg, hierarchy, limit);
  const targetsPath = path.join(discoveredBase, `targets-${provider}-${date}.json`);
  await fs.writeFile(targetsPath, JSON.stringify({
    provider,
    date,
    total: targetUrls.length,
    urls: targetUrls
  }, null, 2), "utf8");

  // 3) fetch targets
  let fetchOk = 0;
  let fetchFail = 0;
  const toId = provider === "tencent" ? tencentIdFromUrl : aliyunIdFromUrl;
  for (const url of targetUrls) {
    const id = toId(url);
    if (!id) continue;
    const res = await requestUrl(url);
    const outDir = path.join(rawBase, id);
    await ensureDir(outDir);
    if (res.statusCode < 200 || res.statusCode >= 300) {
      fetchFail += 1;
      await fs.writeFile(path.join(outDir, "meta.json"), JSON.stringify({
        id, url, snapshot_date: date, fetched_at: new Date().toISOString(), http_status: res.statusCode
      }, null, 2), "utf8");
      continue;
    }
    await fs.writeFile(path.join(outDir, "raw.html"), res.body, "utf8");
    await fs.writeFile(path.join(outDir, "meta.json"), JSON.stringify({
      id, url, snapshot_date: date, fetched_at: new Date().toISOString(), http_status: res.statusCode, bytes: Buffer.byteLength(res.body, "utf8")
    }, null, 2), "utf8");
    fetchOk += 1;
  }

  // 4) clean + normalize
  let cleanOk = 0;
  let cleanFail = 0;
  for (const url of targetUrls) {
    const id = toId(url);
    if (!id) continue;
    const rawHtmlPath = path.join(rawBase, id, "raw.html");
    const html = await readJsonSafe(path.join(rawBase, id, "meta.json"));
    if (!html || Number(html.http_status) < 200 || Number(html.http_status) >= 300) {
      cleanFail += 1;
      continue;
    }
    const rawHtml = await fs.readFile(rawHtmlPath, "utf8");
    const clean = cleanFromHtml(rawHtml, url, id, date);
    const normalized = normalizeClean(clean);
    const outDir = path.join(cleanBase, id);
    await ensureDir(outDir);
    await fs.writeFile(path.join(outDir, "clean.json"), JSON.stringify(clean, null, 2), "utf8");
    await fs.writeFile(path.join(outDir, "normalized.json"), JSON.stringify(normalized, null, 2), "utf8");
    cleanOk += 1;
  }

  // 5) compare step1 overview list
  const prevHierarchy =
    (await readJsonSafe(path.join(historyDir, `hierarchy-${provider}-${prevDate}.json`))) || { level2_groups: {} };
  const include = (cfg.included_level2_groups || []).length > 0 ? cfg.included_level2_groups : Object.keys(hierarchy.level2_groups || {});
  const overviewByGroup = {};
  let addedTotal = 0;
  let removedTotal = 0;
  for (const g of include) {
    const currList = hierarchy.level2_groups[g] || [];
    const prevList = prevHierarchy.level2_groups[g] || [];
    const currMap = new Map(currList.map((x) => [x.id, x]));
    const prevMap = new Map(prevList.map((x) => [x.id, x]));
    const added = [];
    const removed = [];
    for (const [id, item] of currMap) if (!prevMap.has(id)) added.push(item);
    for (const [id, item] of prevMap) if (!currMap.has(id)) removed.push(item);
    addedTotal += added.length;
    removedTotal += removed.length;
    overviewByGroup[g] = { added, removed };
  }
  const overviewDiff = {
    step: "compare-overview-list",
    provider,
    source_page: cfg.overview_url,
    curr_date: date,
    prev_date: prevDate,
    included_level2_groups: include,
    summary: { added_total: addedTotal, removed_total: removedTotal },
    by_group: overviewByGroup
  };
  const overviewDiffPath = path.join(diffBase, `overview-list-diff-${provider}.json`);
  await fs.writeFile(overviewDiffPath, JSON.stringify(overviewDiff, null, 2), "utf8");

  // 6) compare step2 interfaces
  const byGroup = {};
  let changedDocs = 0;
  let addedDocs = 0;
  let removedDocs = 0;
  let unchangedDocs = 0;
  for (const g of include) {
    const currList = hierarchy.level2_groups[g] || [];
    const prevList = prevHierarchy.level2_groups[g] || [];
    const currMap = new Map(currList.map((x) => [x.id, x]));
    const prevMap = new Map(prevList.map((x) => [x.id, x]));
    const allIds = Array.from(new Set([...currMap.keys(), ...prevMap.keys()])).sort();
    const docs = [];
    for (const id of allIds) {
      const currNorm = await readJsonSafe(path.join(base, "clean", date, id, "normalized.json"));
      const prevNorm = await readJsonSafe(path.join(base, "clean", prevDate, id, "normalized.json"));
      let status = "unchanged";
      if (currMap.has(id) && !prevMap.has(id)) status = "added";
      else if (!currMap.has(id) && prevMap.has(id)) status = "removed";
      else if (!currNorm || !prevNorm) status = "missing_snapshot";
      else if (currNorm.page_hash !== prevNorm.page_hash) status = "changed";

      if (status === "changed") changedDocs += 1;
      else if (status === "added") addedDocs += 1;
      else if (status === "removed") removedDocs += 1;
      else if (status === "unchanged") unchangedDocs += 1;

      const sectionTextDiff = (status === "changed" && currNorm && prevNorm)
        ? diffMap(currNorm.section_hashes || {}, prevNorm.section_hashes || {})
        : { changed: [], added: [], removed: [] };
      const sectionHtmlDiff = (status === "changed" && currNorm && prevNorm)
        ? diffMap(currNorm.section_html_hashes || {}, prevNorm.section_html_hashes || {})
        : { changed: [], added: [], removed: [] };

      const changePayload = (status === "changed" && currNorm && prevNorm)
        ? buildChangePayload(currNorm, prevNorm, sectionTextDiff, sectionHtmlDiff)
        : null;

      docs.push({
        id,
        title: (currNorm && currNorm.title) || (prevNorm && prevNorm.title) || "",
        url: (currMap.get(id) && currMap.get(id).url) || (prevMap.get(id) && prevMap.get(id).url) || "",
        status,
        page_hash_curr: currNorm ? currNorm.page_hash : null,
        page_hash_prev: prevNorm ? prevNorm.page_hash : null,
        section_text_diff: sectionTextDiff,
        section_html_diff: sectionHtmlDiff,
        ...(changePayload ? { change_payload: changePayload } : {})
      });
    }
    byGroup[g] = { total: docs.length, docs };
  }

  const interfaceDiff = {
    step: "compare-interface-diffs",
    provider,
    curr_date: date,
    prev_date: prevDate,
    included_level2_groups: include,
    summary: {
      changed_docs: changedDocs,
      added_docs: addedDocs,
      removed_docs: removedDocs,
      unchanged_docs: unchangedDocs
    },
    by_group: byGroup
  };
  const interfacesDiffPath = path.join(diffBase, `interfaces-diff-${provider}.json`);
  await fs.writeFile(interfacesDiffPath, JSON.stringify(interfaceDiff, null, 2), "utf8");

  // 额外写一个 run manifest，便于快速定位本次产物
  const manifestPath = path.join(base, "runs", reportType, `${provider}-${date}.json`);
  await ensureDir(path.dirname(manifestPath));
  await fs.writeFile(
    manifestPath,
    JSON.stringify(
      {
        provider,
        report_type: reportType,
        date,
        prev_date: prevDate,
        hierarchy_latest: hierarchyLatestPath,
        hierarchy_dated: hierarchyDatedPath,
        targets: targetsPath,
        diff_overview: overviewDiffPath,
        diff_interfaces: interfacesDiffPath
      },
      null,
      2
    ),
    "utf8"
  );

  console.log(JSON.stringify({
    step: "run-monitor-v2",
    provider,
    report_type: reportType,
    date,
    prev_date: prevDate,
    targets: targetUrls.length,
    fetch: { ok: fetchOk, fail: fetchFail },
    clean_normalize: { ok: cleanOk, fail: cleanFail },
    overview_summary: overviewDiff.summary,
    interface_summary: interfaceDiff.summary,
    artifacts: {
      hierarchy_latest: hierarchyLatestPath,
      hierarchy_dated: hierarchyDatedPath,
      targets: targetsPath,
      diff_overview: overviewDiffPath,
      diff_interfaces: interfacesDiffPath,
      manifest: manifestPath
    },
    output_root: base
  }, null, 2));
}

run().catch((err) => {
  console.error(err.message);
  process.exit(1);
});

