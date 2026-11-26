export const TAGS = [
  "科创竞赛",
  "企业招聘",
  "科研招募",
  "讲座沙龙",
  "社团活动",
  "志愿公益",
  "考试认证",
  "评奖评优",
  "日常活动",
];

const STAR_WORDS = ["", "一星", "二星", "三星", "四星", "五星"];
const SUFFIX_DAY = { 初: 10, 上旬: 10, 中: 15, 中旬: 15, 底: 28, 下旬: 28 };

export function todayISO(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatChineseDate(iso) {
  const [y, m, d] = iso.split("-");
  return `${y}年${Number(m)}月${Number(d)}日`;
}

export function starWord(n) {
  return STAR_WORDS[n] || "";
}

export function newId(prefix) {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj?.getRandomValues) {
    const bytes = cryptoObj.getRandomValues(new Uint8Array(6));
    return prefix + [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  return prefix + Math.random().toString(16).slice(2, 14);
}

function pad(n) {
  return String(n).padStart(2, "0");
}

function normalizeDigits(text) {
  return text
    .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xff10 + 0x30))
    .replace(/[：]/g, ":")
    .replace(/[．]/g, ".");
}

function inferYear(month, today) {
  const year = Number(today.slice(0, 4));
  const thisMonth = Number(today.slice(5, 7));
  if (month + 6 < thisMonth) return year + 1;
  if (month > thisMonth + 6) return year - 1;
  return year;
}

function pushDate(list, year, month, day) {
  const y = Number(year);
  const m = Number(month);
  const d = Number(day);
  if (m < 1 || m > 12 || d < 1 || d > 31) return;
  const iso = `${y}-${pad(m)}-${pad(d)}`;
  const check = new Date(`${iso}T00:00:00`);
  if (check.getFullYear() !== y || check.getMonth() + 1 !== m || check.getDate() !== d) return;
  list.push(iso);
}

export function daysBetween(from, to) {
  const a = Date.parse(`${from}T00:00:00`);
  const b = Date.parse(`${to}T00:00:00`);
  return Math.round((b - a) / 86400000);
}

export function extractDates(text, today) {
  const source = normalizeDigits(text || "");
  const found = [];
  const pattern = /20\d{2}[.\-/年]\d{1,2}[.\-/月]\d{1,2}日?|20\d{2}年\d{1,2}月(?:底|初|上旬|中旬|下旬)|20\d{2}年\d{1,2}月(?![\d日])|(?<![0-9.])\d{1,2}月\d{1,2}日|(?<![0-9.])\d{1,2}月(?:底|初|上旬|中旬|下旬)|(?<!\d)\d{1,2}\.\d{1,2}(?!\d)/g;
  for (const match of source.matchAll(pattern)) {
    const token = match[0];
    let hit = token.match(/^(\d{4})[.\-/年](\d{1,2})[.\-/月](\d{1,2})/);
    if (hit) {
      pushDate(found, hit[1], hit[2], hit[3]);
      continue;
    }
    hit = token.match(/^(\d{4})年(\d{1,2})月(底|初|上旬|中旬|下旬)/);
    if (hit) {
      pushDate(found, hit[1], hit[2], SUFFIX_DAY[hit[3]]);
      continue;
    }
    hit = token.match(/^(\d{4})年(\d{1,2})月$/);
    if (hit) {
      pushDate(found, hit[1], hit[2], 1);
      continue;
    }
    hit = token.match(/^(\d{1,2})月(\d{1,2})日/);
    if (hit) {
      pushDate(found, inferYear(Number(hit[1]), today), hit[1], hit[2]);
      continue;
    }
    hit = token.match(/^(\d{1,2})月(底|初|上旬|中旬|下旬)/);
    if (hit) {
      pushDate(found, inferYear(Number(hit[1]), today), hit[1], SUFFIX_DAY[hit[2]]);
      continue;
    }
    hit = token.match(/^(\d{1,2})\.(\d{1,2})$/);
    if (hit) pushDate(found, inferYear(Number(hit[1]), today), hit[1], hit[2]);
  }
  return [...new Set(found)].sort();
}

export function parseDeadline(text, today) {
  const raw = text || "";
  const dates = extractDates(raw, today);
  const at = dates[0] || null;
  const compact = raw.replace(/\s+/g, "");
  let kind = "see_text";
  if (/报满即止/.test(raw)) kind = "until_full";
  else if (/无需报名|不必报名|不用报名|无需提前/.test(raw)) kind = "none";
  else if (at) kind = "dated";
  else if (/未给出|尚未公布|待定|尽快|尽早|暂无|开放中/.test(raw) || /^(无|未知|未明确|未确定|暂无|待定)$/.test(compact)) kind = "unknown";
  const expired = !!(at && at < today) || /已截|已过期/.test(raw);
  return { kind, at, expired, soonish: /尽快|尽早/.test(raw) };
}

export function classify(activity, today) {
  const deadlineText = activity.deadline || "";
  const deadline = parseDeadline(deadlineText, today);
  const eventDates = [
    ...extractDates(activity.start || "", today),
    ...extractDates(activity.end || "", today),
  ].sort();
  const eventMax = eventDates.length ? eventDates[eventDates.length - 1] : null;
  const eventDays = eventMax ? daysBetween(today, eventMax) : null;
  const eventFuture = eventDays != null && eventDays >= 0;
  const eventPast = eventDays != null && eventDays < 0;
  const ongoing = /已启动|赛程为准|随赛程|长期有效|长期开放/.test(`${activity.start || ""} ${activity.end || ""}`);
  const deadlinePast = !!(deadline.at && deadline.at < today) || /已截|已过期/.test(deadlineText);
  const deadlineOpen = !!(deadline.at && deadline.at >= today);
  const hardDeadline = deadline.kind === "dated" || /已截|已过期/.test(deadlineText);
  const days = deadline.at ? daysBetween(today, deadline.at) : null;
  const soonish = deadline.soonish;
  const eventSoon = eventDays != null && eventDays >= 0 && eventDays <= 30;

  let bucket;
  if (!deadlineOpen && (eventPast || (deadlinePast && hardDeadline && !eventFuture && !ongoing))) bucket = "done";
  else if (
    deadline.kind === "until_full" ||
    (days != null && days >= 0 && days <= 30) ||
    (soonish && !deadlinePast) ||
    (eventSoon && ["unknown", "see_text", "none"].includes(deadline.kind) && !deadlinePast)
  ) bucket = "soon";
  else if (deadlinePast && (eventFuture || ongoing)) bucket = "scheduled";
  else bucket = "open";

  let pill = "截止未定";
  if (bucket === "done") pill = "已结束";
  else if (days === 0) pill = "今天截止";
  else if (days != null && days > 0 && days <= 30) pill = `还有 ${days} 天`;
  else if (deadline.kind === "until_full") pill = "报满即止";
  else if (deadlinePast) pill = "报名已截止";
  else if (soonish) pill = "建议尽快";
  else if (deadline.kind === "none" && eventSoon) pill = `活动还有 ${eventDays} 天`;
  else if (deadline.kind === "none") pill = "无需报名";
  else if (days != null && days > 30) pill = "未截止";
  else if (eventSoon) pill = `活动还有 ${eventDays} 天`;

  const rail = bucket !== "done" && (bucket === "soon" || (eventDays != null && eventDays >= 0 && eventDays <= 21));
  return { bucket, pill, days, eventDays, eventMax, deadline, rail };
}

export function pillTone(info) {
  if (info.bucket === "done") return "muted";
  if (info.days != null && info.days >= 0 && info.days <= 7) return "hot";
  if (info.bucket === "soon" || info.pill === "报满即止" || info.pill === "建议尽快") return "warm";
  if (info.pill === "报名已截止") return "closed";
  return "muted";
}

export function summarize(list, today) {
  const base = list.filter((item) => !item.archived);
  const summary = { active: 0, soon: 0, done: 0, all: base.length, focus: 0 };
  for (const item of base) {
    const info = classify(item, today);
    if (info.bucket === "done") summary.done += 1;
    else summary.active += 1;
    if (info.bucket === "soon") summary.soon += 1;
    if (item.importance >= 4 && info.bucket !== "done") summary.focus += 1;
  }
  return summary;
}

export function matchesQuery(activity, query) {
  const parts = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!parts.length) return true;
  const blob = [
    activity.title,
    activity.organizer,
    activity.audience,
    activity.place,
    activity.highlight,
    activity.collector,
    activity.deadline,
    activity.signup,
    activity.start,
    activity.end,
    activity.sourceUrl,
    ...(activity.tags || []),
  ].join("\n").toLowerCase();
  return parts.every((part) => blob.includes(part));
}

function rankOf(info) {
  return { soon: 0, scheduled: 1, open: 2, done: 3 }[info.bucket] ?? 4;
}

export function compareActivities(a, b, today, sort) {
  if (sort === "sheet") return (a.seq || 0) - (b.seq || 0);
  if (sort === "importance") {
    const byStar = (b.importance || 0) - (a.importance || 0);
    if (byStar) return byStar;
  }
  const ia = classify(a, today);
  const ib = classify(b, today);
  const byBucket = rankOf(ia) - rankOf(ib);
  if (byBucket) return byBucket;
  if (ia.bucket === "soon") {
    const da = ia.days == null ? 9999 : ia.days;
    const db = ib.days == null ? 9999 : ib.days;
    if (da !== db) return da - db;
  }
  const byStar = (b.importance || 0) - (a.importance || 0);
  if (byStar) return byStar;
  return (a.seq || 0) - (b.seq || 0);
}

export function visibleActivities(list, options, today) {
  const range = options.range || "active";
  return list
    .filter((item) => {
      if (item.archived && !options.includeArchived) return false;
      if (!matchesQuery(item, options.query || "")) return false;
      const info = classify(item, today);
      if (range === "active" && info.bucket === "done") return false;
      if (range === "soon" && info.bucket !== "soon") return false;
      if (range === "done" && info.bucket !== "done") return false;
      if (options.focus && !(item.importance >= 4)) return false;
      if (options.tag && !(item.tags || []).includes(options.tag)) return false;
      return true;
    })
    .sort((a, b) => compareActivities(a, b, today, options.sort || "urgency"));
}

export function railItems(list, today) {
  return list
    .filter((item) => !item.archived && classify(item, today).rail)
    .sort((a, b) => {
      const rank = (item) => {
        const info = classify(item, today);
        const nums = [info.days, info.eventDays].filter((n) => n != null && n >= 0);
        return nums.length ? Math.min(...nums) : 999;
      };
      return rank(a) - rank(b) || (b.importance || 0) - (a.importance || 0);
    });
}

export function normalizeTitle(text) {
  return (text || "").toLowerCase().replace(/\s+/g, "").replace(/[《》「」“”"'‘’()（）【】[\]·—\-：:，,。.!！？?]/g, "");
}

export function findSimilar(title, activities, exceptId) {
  const needle = normalizeTitle(title);
  if (needle.length < 4) return [];
  return activities.filter((item) => {
    if (item.id === exceptId || item.archived) return false;
    const hay = normalizeTitle(item.title);
    if (!hay) return false;
    if (hay === needle) return true;
    return needle.length >= 8 && (hay.includes(needle) || needle.includes(hay));
  });
}

export function validateActivity(fields) {
  const errors = {};
  if (!fields.title || fields.title.trim().length < 2) errors.title = "请填写活动名称。";
  if (!fields.tags?.length) errors.tags = "请至少选一个类型。";
  if (!fields.audience?.trim()) errors.audience = "请填写面向对象。";
  if (!fields.deadline?.trim()) errors.deadline = "请填写报名截止。没有截止日期就写「无需报名」或「未给出截止日期」。";
  if (!fields.collector?.trim()) errors.collector = "请填写收集人。";
  const importance = Number(fields.importance);
  if (!(importance >= 1 && importance <= 5)) errors.importance = "请选择重要程度。";
  if (!fields.signup?.trim() && !fields.sourceUrl?.trim()) {
    errors.signup = "报名方式和原文链接至少填一项，同学才知道怎么参加。";
  }
  return errors;
}

export function pickActivity(fields) {
  const since = fields.sinceIssue === "" || fields.sinceIssue == null ? null : Number(fields.sinceIssue);
  return {
    title: (fields.title || "").trim(),
    organizer: (fields.organizer || "").trim(),
    tags: [...(fields.tags || [])],
    audience: (fields.audience || "").trim(),
    start: (fields.start || "").trim(),
    end: (fields.end || "").trim(),
    deadline: (fields.deadline || "").trim(),
    place: (fields.place || "").trim(),
    signup: (fields.signup || "").trim(),
    sourceUrl: (fields.sourceUrl || "").trim(),
    highlight: (fields.highlight || "").trim(),
    collector: (fields.collector || "").trim(),
    importance: Number(fields.importance) || 0,
    sinceIssue: Number.isFinite(since) && since > 0 ? since : null,
    archived: !!fields.archived,
    seq: Number(fields.seq) || 0,
  };
}

export function extractUrls(text) {
  if (!text) return [];
  const found = [];
  const pattern = /https?:\/\/[^\s<>"']+/g;
  for (const match of text.matchAll(pattern)) {
    found.push(match[0].replace(/[),.;，。；、）\]]+$/g, ""));
  }
  if (!found.length) {
    const bare = text.trim();
    if (/^(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s]*)?$/i.test(bare)) found.push(`https://${bare}`);
    else {
      const inline = /(?:^|[^\w@/])((?:[a-z0-9-]+\.)+[a-z]{2,})(?![\w])/gi;
      for (const match of text.matchAll(inline)) {
        const domain = match[1];
        if (domain.includes(".")) found.push(`https://${domain}`);
      }
    }
  }
  return [...new Set(found)];
}

export function safeHttpUrl(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") return parsed.href;
  } catch {
    return "";
  }
  return "";
}

function csvCell(value) {
  const text = (value ?? "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function toCsv(activities) {
  const headers = ["活动名称", "主办方", "类型标签", "面向对象", "开始时间", "结束时间", "报名截止", "地点/线上链接", "报名方式/链接", "原文链接", "一句话亮点概括", "收集人", "重要程度", "期号"];
  const lines = [headers.join(",")];
  for (const item of activities) {
    lines.push([
      item.title,
      item.organizer,
      (item.tags || []).join("、"),
      item.audience,
      item.start,
      item.end,
      item.deadline,
      item.place,
      item.signup,
      item.sourceUrl,
      item.highlight,
      item.collector,
      starWord(item.importance),
      item.sinceIssue ? String(item.sinceIssue) : "",
    ].map(csvCell).join(","));
  }
  return `\uFEFF${lines.join("\r\n")}`;
}

export function digestText(list, today, url) {
  const items = railItems(list, today);
  if (!items.length) {
    return `【计算机学院科创快报】\n未来一段时间没有特别临近的截止。\n完整总表：${url}`;
  }
  const lines = items.map((item, index) => {
    const info = classify(item, today);
    return `${index + 1}. ${item.title}｜${info.pill}｜${item.deadline || "截止未定"}`;
  });
  return `【计算机学院科创快报】临近提醒\n${lines.join("\n")}\n\n完整总表：${url}`;
}

export function collectorStats(activities, submissions) {
  const published = new Map();
  const pending = new Map();
  for (const item of activities) {
    if (item.archived) continue;
    const name = item.collector || "未署名";
    published.set(name, (published.get(name) || 0) + 1);
  }
  for (const item of submissions) {
    if (item.status !== "pending") continue;
    const name = item.collector || item.submitterName || "未署名";
    pending.set(name, (pending.get(name) || 0) + 1);
  }
  const names = new Set([...published.keys(), ...pending.keys()]);
  return [...names]
    .map((name) => ({ name, published: published.get(name) || 0, pending: pending.get(name) || 0 }))
    .sort((a, b) => b.published - a.published || b.pending - a.pending || a.name.localeCompare(b.name, "zh"));
}
