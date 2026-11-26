import {
  TAGS,
  todayISO,
  formatChineseDate,
  classify,
  pillTone,
  summarize,
  visibleActivities,
  railItems,
  validateActivity,
  findSimilar,
  pickActivity,
  toCsv,
  digestText,
  extractUrls,
  safeHttpUrl,
  collectorStats,
} from "./logic.js";
import { loadSeed, createBackend, inspectConfig } from "./store.js";

const state = {
  config: {},
  seed: [],
  activities: [],
  submissions: [],
  session: null,
  backend: null,
  query: "",
  range: "active",
  tag: "",
  focus: false,
  sort: "urgency",
  notice: null,
  loadError: "",
  configError: "",
  remoteOk: false,
  remoteCount: 0,
  seedStatus: null,
  usingBackup: false,
  settingsError: "",
  fileProtocol: false,
  seedError: "",
  adminTab: "pending",
  adminQuery: "",
  authTab: "in",
  prefill: null,
};

const OLD_TABLE = "https://docs.qq.com/smartsheet/DSmFxZ3J6UVFFRVZs";
const OLD_FORM = "https://docs.qq.com/smartsheet/form/JaqgrzQQEEVl%2Ft00i2h%2FvVLamN?tab=t00i2h";

function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  const later = {};
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (value == null || value === false) continue;
      if (key === "class") el.className = value;
      else if (key === "dataset") Object.assign(el.dataset, value);
      else if (key === "value" || key === "checked" || key === "readOnly") later[key] = value;
      else if (key.startsWith("on") && typeof value === "function") el.addEventListener(key.slice(2).toLowerCase(), value);
      else if (value === true) el.setAttribute(key, "");
      else el.setAttribute(key, String(value));
    }
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  if ("value" in later) el.value = later.value;
  if ("checked" in later) el.checked = later.checked;
  if ("readOnly" in later) el.readOnly = later.readOnly;
  return el;
}

function route() {
  const parts = (location.hash.replace(/^#/, "") || "/").split("/").filter(Boolean);
  return { name: parts[0] || "home", id: decodeURIComponent(parts[1] || "") };
}

function routePath() {
  const current = route();
  if (current.name === "home") return "/";
  return current.id ? `/${current.name}/${current.id}` : `/${current.name}`;
}

function go(path) {
  const next = path === "/" ? "#/" : `#${path}`;
  if ((location.hash || "#/") === next) {
    render();
    return;
  }
  location.hash = next;
}

function humanize(error) {
  const message = error?.message || String(error || "");
  if (error?.code === "confirm" || message === "CONFIRM") {
    return "注册信息已记下，但邮箱还要确认。请维护者在 Supabase 关掉 Confirm email，部员才能注册后马上投稿。";
  }
  if (/row-level security/i.test(message)) return "没有写入权限。请确认已登录；管理员还要在数据库里把 role 设为 admin。";
  if (/does not exist|schema cache|Could not find the table/i.test(message)) return "数据库还没有表。请在 Supabase 的 SQL Editor 里运行 supabase/schema.sql。";
  if (/invalid login credentials/i.test(message)) return "邮箱或密码不对。";
  if (/already registered|already been registered/i.test(message)) return "这个邮箱注册过了，直接登录。";
  if (/email not confirmed/i.test(message)) return "邮箱还没确认。请到 Supabase 关掉 Confirm email，或先去邮箱点确认。";
  if (/password/i.test(message) && /least|short|weak|6/i.test(message)) return "密码至少 6 位。";
  if (/Failed to fetch|NetworkError|Load failed|network/i.test(message)) return "网络没连上数据库。";
  return message;
}

function paintFlash() {
  const flash = document.getElementById("flash");
  if (flash) flash.replaceChildren(...banners());
}

function notify(text, kind = "ok") {
  state.notice = { text, kind };
  paintFlash();
  clearTimeout(notify.timer);
  notify.timer = setTimeout(() => {
    state.notice = null;
    paintFlash();
  }, 4200);
}

async function finish(message, path) {
  await refreshData();
  notify(message);
  go(path);
}

function banner(text, kind, extra) {
  return h("div", { class: `banner ${kind}`, role: "status" }, text, extra || null);
}

function banners() {
  const nodes = [];
  const configText = {
    service_role: "config.js 里填的是 service_role 密钥。请换成 anon public key，service_role 不能放进网页。",
    bad_key: "config.js 里的密钥不是 anon public key。",
    bad_url: "config.js 里的数据库地址不对。",
  }[state.configError];
  if (state.fileProtocol) {
    nodes.push(banner("现在是直接打开文件，浏览器会拦住总表。请在「网站」文件夹运行 python -m http.server 8765，再打开 http://127.0.0.1:8765 。", "warn"));
  }
  if (configText) nodes.push(banner(configText, "bad"));
  if (state.backend?.mode === "demo") {
    nodes.push(banner("正在这台电脑上试用。投稿只在这个浏览器里，同学的手机上看不到。", "warn",
      h("button", { type: "button", class: "ghost", onClick: endDemo }, "结束试用")));
  }
  if (state.loadError && state.backend?.mode === "remote") {
    nodes.push(banner("暂时连不上线上数据库，先显示仓库里保存的总表。", "warn"));
  }
  if (state.notice) nodes.push(banner(state.notice.text, state.notice.kind === "bad" ? "bad" : "ok"));
  return nodes;
}

function endDemo() {
  localStorage.removeItem("bulletin.demo");
  location.reload();
}

function startDemo() {
  localStorage.setItem("bulletin.demo", "1");
  location.reload();
}

function owns(sub) {
  if (!state.session) return false;
  if (state.backend.mode === "demo") return sub.submitterName === state.session.name;
  return sub.submitterId === state.session.id;
}

function setBadge(id, count) {
  const el = document.getElementById(id);
  if (!el) return;
  el.hidden = !count;
  el.textContent = count ? String(count) : "";
}

function syncNav() {
  const current = route().name === "activity" ? "home" : route().name;
  for (const link of document.querySelectorAll("#nav a[data-route]")) {
    if (link.dataset.route === current) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  const login = document.getElementById("nav-login");
  const logout = document.getElementById("nav-logout");
  if (state.session) {
    const role = state.session.role === "admin" ? "管理员" : "部员";
    login.textContent = `${state.session.name} · ${role}`;
    logout.hidden = false;
  } else {
    login.textContent = "登录";
    logout.hidden = true;
  }
  logout.onclick = async () => {
    await state.backend.signOut();
    state.session = null;
    state.submissions = [];
    await refreshData();
    go("/");
  };
  const today = document.getElementById("today-line");
  if (today) today.textContent = `${formatChineseDate(todayISO())} · 公开总表，大约两周一期海报`;
  const pending = state.submissions.filter((item) => item.status === "pending");
  setBadge("badge-admin", state.session?.role === "admin" ? pending.length : 0);
  setBadge("badge-mine", state.session?.role === "user" ? pending.filter(owns).length : 0);
}

function render() {
  if (route().name !== "submit") state.prefill = null;
  syncNav();
  paintFlash();
  document.getElementById("app").replaceChildren(page(route()));
}

function page(current) {
  const pages = {
    home: viewHome,
    table: viewTable,
    activity: () => viewActivity(current.id),
    submit: viewSubmit,
    mine: viewMine,
    admin: viewAdmin,
    about: viewAbout,
    login: viewLogin,
    maintain: viewMaintain,
  };
  return (pages[current.name] || viewMissing)();
}

function stars(count) {
  const wrap = h("span", { class: "stars", "aria-label": `重要程度 ${count || 0} 星` });
  for (let i = 1; i <= 5; i += 1) wrap.append(h("span", { class: i <= count ? "on" : "" }, "★"));
  return wrap;
}

function extLink(url, label) {
  const href = safeHttpUrl(url);
  if (!href) return null;
  return h("a", { class: "button", href, target: "_blank", rel: "noopener noreferrer" }, label);
}

function actionLinks(item) {
  const nodes = [];
  const seen = new Set();
  const signup = extractUrls(item.signup)[0];
  const source = extractUrls(item.sourceUrl)[0];
  if (signup) {
    const node = extLink(signup, "报名入口");
    if (node) {
      nodes.push(node);
      seen.add(signup);
    }
  }
  if (source && !seen.has(source)) {
    const node = extLink(source, "原文");
    if (node) nodes.push(node);
  }
  return nodes;
}

function linkify(text) {
  const frag = document.createDocumentFragment();
  if (!text) {
    frag.append("—");
    return frag;
  }
  const pattern = /https?:\/\/[^\s<>"']+/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > last) frag.append(text.slice(last, match.index));
    const raw = match[0].replace(/[),.;，。；、）\]]+$/g, "");
    const href = safeHttpUrl(raw);
    frag.append(href ? h("a", { href, target: "_blank", rel: "noopener noreferrer" }, "打开链接") : raw);
    last = match.index + match[0].length;
  }
  if (last === 0) {
    const bare = text.trim();
    if (/^(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/\S*)?$/i.test(bare)) {
      const href = safeHttpUrl(`https://${bare}`);
      if (href) return h("a", { href, target: "_blank", rel: "noopener noreferrer" }, bare);
    }
  }
  if (last < text.length) frag.append(text.slice(last));
  return frag;
}

function editButton(item) {
  if (state.session?.role !== "admin") return null;
  return h("button", { type: "button", class: "ghost", onClick: () => openEditor(item, "edit") }, "编辑");
}

function card(item, today) {
  const info = classify(item, today);
  return h("article", { class: "card" },
    h("div", { class: "card-top" }, stars(item.importance), h("span", { class: `pill ${pillTone(info)}` }, info.pill)),
    h("h2", null, h("a", { href: `#/activity/${encodeURIComponent(item.id)}` }, item.title)),
    item.organizer ? h("p", { class: "org" }, item.organizer) : null,
    h("p", { class: "audience" }, item.audience || "对象未注明"),
    h("p", { class: "when" }, h("span", { class: "k" }, "报名截止"), item.deadline || "未注明"),
    item.highlight ? h("p", { class: "highlight" }, item.highlight) : null,
    h("div", { class: "card-meta" },
      ...(item.tags || []).map((tag) => h("span", { class: "tag" }, tag)),
      h("span", null, item.collector || "未署名"),
      item.sinceIssue ? h("span", null, `第${item.sinceIssue}期`) : null),
    h("div", { class: "card-actions" }, ...actionLinks(item), editButton(item)));
}

function filterBar() {
  const today = todayISO();
  const base = state.activities.filter((item) => !item.archived);
  const counts = { active: 0, soon: 0, done: 0, all: base.length };
  const tagCounts = Object.fromEntries(TAGS.map((tag) => [tag, 0]));
  for (const item of base) {
    const info = classify(item, today);
    if (info.bucket !== "done") counts.active += 1;
    if (info.bucket === "soon") counts.soon += 1;
    if (info.bucket === "done") counts.done += 1;
    const inRange = state.range === "all"
      || (state.range === "active" && info.bucket !== "done")
      || (state.range === "soon" && info.bucket === "soon")
      || (state.range === "done" && info.bucket === "done");
    if (inRange && (!state.focus || item.importance >= 4)) {
      for (const tag of item.tags || []) if (tag in tagCounts) tagCounts[tag] += 1;
    }
  }
  const chip = (id, label) => h("button", {
    type: "button",
    class: state.range === id ? "chip on" : "chip",
    "aria-pressed": state.range === id ? "true" : "false",
    onClick: () => { state.range = id; render(); },
  }, label);
  const select = h("select", {
    "aria-label": "排序",
    value: state.sort,
    onChange: (event) => { state.sort = event.target.value; fillResults(); },
  },
  h("option", { value: "urgency" }, "按紧急程度"),
  h("option", { value: "importance" }, "按重要程度"),
  h("option", { value: "sheet" }, "按收录顺序"));
  return h("div", { class: "filters" },
    h("div", { class: "ranges" },
      chip("active", `进行中 ${counts.active}`),
      chip("soon", `快截止 ${counts.soon}`),
      chip("done", `已结束 ${counts.done}`),
      chip("all", `全部 ${counts.all}`),
      h("button", {
        type: "button",
        class: state.focus ? "chip on" : "chip",
        "aria-pressed": state.focus ? "true" : "false",
        onClick: () => { state.focus = !state.focus; render(); },
      }, "四星及以上")),
    h("div", { class: "tags" }, TAGS.map((tag) => h("button", {
      type: "button",
      class: state.tag === tag ? "chip on" : "chip",
      "aria-pressed": state.tag === tag ? "true" : "false",
      onClick: () => { state.tag = state.tag === tag ? "" : tag; render(); },
    }, `${tag} ${tagCounts[tag]}`))),
    h("div", { class: "search-row" },
      h("input", {
        id: "q",
        type: "search",
        placeholder: "搜索活动、主办方、收集人",
        value: state.query,
        autocomplete: "off",
        onInput: (event) => { state.query = event.target.value; fillResults(); },
      }),
      h("button", {
        type: "button",
        class: "ghost",
        id: "clear-q",
        hidden: !state.query,
        onClick: () => { state.query = ""; render(); },
      }, "清除"),
      route().name === "table" ? select : null,
      h("button", { type: "button", class: "ghost", onClick: downloadCsv }, "导出 CSV")));
}

function fillResults() {
  const box = document.getElementById("results");
  if (!box) return;
  const today = todayISO();
  box.replaceChildren(route().name === "table" ? tableResults(today) : homeResults(today));
  const clear = document.getElementById("clear-q");
  if (clear) clear.hidden = !state.query.trim();
}

function homeResults(today) {
  const summary = summarize(state.activities, today);
  const showRail = !state.query && state.range === "active" && !state.tag && !state.focus;
  const rail = showRail ? railItems(state.activities, today).slice(0, 8) : [];
  const shown = visibleActivities(state.activities, { ...state, sort: "urgency" }, today);
  return h("div", null,
    h("div", { class: "stats" },
      statButton(summary.active, "进行中", () => { state.range = "active"; state.focus = false; render(); }),
      statButton(summary.soon, "需要盯", () => { state.range = "soon"; render(); }),
      statButton(summary.focus, "四星及以上", () => { state.range = "active"; state.focus = true; render(); }),
      statButton(summary.done, "已结束", () => { state.range = "done"; state.focus = false; render(); })),
    rail.length ? h("section", { class: "rail" },
      h("h2", null, "接下来要盯"),
      h("div", { class: "rail-row" }, rail.map((item) => {
        const info = classify(item, today);
        return h("a", { class: `rail-card ${pillTone(info)}`, href: `#/activity/${encodeURIComponent(item.id)}` },
          h("span", { class: `pill ${pillTone(info)}` }, info.pill),
          h("strong", null, item.title),
          h("span", { class: "hint" }, item.deadline || "截止未定"));
      }))) : null,
    h("p", { class: "count-line" }, `显示 ${shown.length} 条`),
    shown.length ? h("div", { class: "cards" }, shown.map((item) => card(item, today))) : h("p", { class: "empty" }, "没有符合条件的活动。可以换个筛选，或看「已结束」。"),
    h("div", { class: "row-actions" }, h("button", { type: "button", class: "ghost", onClick: copyDigest }, "复制临近提醒")));
}

function statButton(count, label, onClick) {
  return h("button", { type: "button", class: "stat", onClick }, h("strong", null, String(count)), h("span", null, label));
}

function tableResults(today) {
  const rows = visibleActivities(state.activities, state, today);
  if (!rows.length) return h("p", { class: "empty" }, "这组筛选下没有活动。");
  const headers = ["活动", "重要", "类型", "报名截止", "面向对象", "开始", "结束", "地点", "报名", "原文", "亮点", "收集人"];
  return h("div", null,
    h("p", { class: "count-line" }, `显示 ${rows.length} 条，左右滑动可以看全部列。`),
    h("div", { class: "table-scroll" },
      h("table", { class: "sheet" },
        h("thead", null, h("tr", null, headers.map((name) => h("th", null, name)))),
        h("tbody", null, rows.map((item) => h("tr", null,
          h("td", null, h("a", { href: `#/activity/${encodeURIComponent(item.id)}` }, item.title)),
          h("td", null, stars(item.importance)),
          h("td", null, (item.tags || []).join("、")),
          h("td", null, item.deadline || "—"),
          h("td", null, h("div", { class: "clamp" }, item.audience || "—")),
          h("td", null, h("div", { class: "clamp" }, item.start || "—")),
          h("td", null, h("div", { class: "clamp" }, item.end || "—")),
          h("td", null, h("div", { class: "clamp" }, linkify(item.place))),
          h("td", null, h("div", { class: "clamp" }, linkify(item.signup))),
          h("td", null, h("div", { class: "clamp" }, linkify(item.sourceUrl))),
          h("td", null, h("div", { class: "clamp" }, item.highlight || "—")),
          h("td", null, item.collector || "—")))))));
}

function viewHome() {
  return h("div", null,
    h("p", { class: "lede" }, "竞赛、招聘、科研、讲座和截止日期放在一起。先看还来不来得及，再决定要不要点进去。"),
    filterBar(),
    h("div", { id: "results" }, homeResults(todayISO())));
}

function viewTable() {
  return h("div", null,
    h("p", { class: "lede" }, "这是原来那张总表。列还在，只是改成可以搜、可以筛，也能导出回 Excel。"),
    filterBar(),
    h("div", { id: "results" }, tableResults(todayISO())));
}

function viewActivity(id) {
  const item = state.activities.find((entry) => entry.id === id);
  if (!item || (item.archived && state.session?.role !== "admin")) {
    return h("section", { class: "panel" },
      h("h2", null, "没有这条活动"),
      h("p", null, "可能已经下架，或链接是旧的。"),
      h("a", { class: "button", href: "#/" }, "回快报"));
  }
  const info = classify(item, todayISO());
  const rows = [
    ["主办方", item.organizer],
    ["类型", (item.tags || []).join("、")],
    ["面向对象", item.audience],
    ["开始", item.start],
    ["结束", item.end],
    ["报名截止", item.deadline],
    ["地点", item.place],
    ["报名方式", item.signup],
    ["原文", item.sourceUrl],
    ["亮点", item.highlight],
    ["收集人", item.collector],
    ["期号", item.sinceIssue ? `第${item.sinceIssue}期` : ""],
  ].filter(([, value]) => value);
  return h("article", { class: "panel detail-head" },
    item.archived ? banner("这条已下架，同学在列表里看不到。", "warn") : null,
    h("div", { class: "card-top" }, stars(item.importance), h("span", { class: `pill ${pillTone(info)}` }, info.pill)),
    h("h2", null, item.title),
    h("div", { class: "card-actions" }, ...actionLinks(item), editButton(item),
      h("button", { type: "button", class: "ghost", onClick: () => copyLink(item) }, "复制链接")),
    h("dl", { class: "detail" }, rows.flatMap(([label, value]) => [
      h("dt", null, label),
      h("dd", null, linkify(value)),
    ])));
}

function viewSubmit() {
  if (!canWrite()) return closedPanel("投稿");
  if (!state.session) {
    return h("div", null,
      h("h2", null, "投稿"),
      h("p", { class: "lede" }, "总表谁都可以看。部员登录后提交的活动会进审核，管理员收录后才公开。"),
      loginPanel());
  }
  const initial = state.prefill ? { ...blankActivity(), ...state.prefill, tags: state.prefill.tags || [] } : blankActivity();
  state.prefill = null;
  const form = buildForm(initial, { lockCollector: state.session.role !== "admin", showIssue: false });
  return h("form", { class: "panel", onSubmit: (event) => saveNewSubmission(event, form) },
    h("h2", null, "投稿"),
    h("p", { class: "hint" }, "先用上面的搜索看总表里有没有同一条。提交后不会立刻公开。"),
    form.node,
    h("div", { class: "row-actions" }, h("button", { type: "submit", class: "primary" }, "提交审核")));
}

function viewMine() {
  if (!canWrite()) return closedPanel("我的投稿");
  if (!state.session) return h("div", null, h("h2", null, "我的投稿"), loginPanel());
  const mine = state.submissions.filter(owns);
  return h("div", null,
    h("h2", null, "我的投稿"),
    mine.length ? h("div", { class: "cards" }, mine.map((sub) => submissionCard(sub, false))) : h("p", { class: "empty" }, "还没有投稿。审核通过以后，会出现在总表里。"));
}

function viewAdmin() {
  if (!canWrite()) return closedPanel("审核");
  if (!state.session) return h("div", null, h("h2", null, "审核"), loginPanel());
  if (state.session.role !== "admin") {
    return h("section", { class: "panel" },
      h("h2", null, "审核台"),
      h("p", null, `${state.session.name} 目前是部员账号，可以投稿，还不能审核或直接改总表。`),
      h("p", null, "如果这本应是管理员账号，请维护者在数据库里把这个邮箱的 role 改成 admin。"));
  }
  const pending = state.submissions.filter((item) => item.status === "pending").length;
  const tabs = [
    ["pending", pending ? `待审核 ${pending}` : "待审核"],
    ["done", "已处理"],
    ["manage", "总表"],
    ["stats", "统计"],
  ];
  return h("div", null,
    importPanel(),
    h("div", { class: "row-actions" },
      h("button", { type: "button", class: "primary", onClick: () => openEditor(null, "publish") }, "直接收录"),
      ...tabs.map(([id, label]) => h("button", {
        type: "button",
        class: state.adminTab === id ? "chip on" : "chip",
        onClick: () => { state.adminTab = id; render(); },
      }, label))),
    adminPane());
}

function viewAbout() {
  const names = [...new Set(state.activities.map((item) => item.collector).filter(Boolean))].sort((a, b) => a.localeCompare(b, "zh"));
  return h("article", { class: "prose" },
    h("h2", null, "这张表是做什么的"),
    h("p", null, "科创快报不是活动大杂烩，而是给计算机学院同学的近期提醒：竞赛、招聘、科研、讲座，以及什么时候截止。海报大约两周一期，这张网页是一直更新的总表。"),
    h("p", null, "和学校里更全的信息源相比，这里只留对计科同学用得上的内容。目标是少翻、能看清截止日期。"),
    h("h2", null, "谁可以做什么"),
    h("p", null, "同学直接看，不用登录。部员登录后投稿，管理员核对后才公开。管理员也可以直接收录、修改重要程度，或把过期、重复的条目下架。"),
    h("p", null, "做海报时，四星和五星会优先放进重点卡片。收集人用来统计谁提供了消息。"),
    h("h2", null, "从旧总表带过来的内容"),
    h("p", null, "现在这 24 条来自第一期、第二期腾讯文档总表。第二期是累计表，文字以第二期为准。其中「无偿献血」一行的亮点实际写的是迎新晚会彩排，已经改挂到迎新晚会。CSP 有两条：一条是认证本身，一条是南京大学考点，都保留。"),
    h("p", null, "旧总表：", h("a", { href: OLD_TABLE, target: "_blank", rel: "noopener noreferrer" }, "腾讯文档总表"), "。旧收集表：", h("a", { href: OLD_FORM, target: "_blank", rel: "noopener noreferrer" }, "腾讯文档收集表"), "。"),
    names.length ? h("p", null, `感谢提供信息的同学：${names.join("、")}。`) : null);
}

function viewLogin() {
  if (state.session) {
    const admin = state.session.role === "admin";
    return h("section", { class: "panel" },
      h("h2", null, state.session.name),
      h("p", null, admin ? "你是管理员，可以审核、直接收录和修改总表。" : "你是部员。投稿后要等管理员收录，才会出现在总表里。"),
      h("div", { class: "row-actions" },
        h("a", { class: "button", href: admin ? "#/admin" : "#/submit" }, admin ? "去审核" : "去投稿"),
        h("button", { type: "button", class: "ghost", onClick: () => document.getElementById("nav-logout").click() }, "退出")));
  }
  return h("div", null, h("h2", null, "登录"), loginPanel());
}

function viewMaintain() {
  const mode = state.backend?.mode;
  let status = "现在是公开阅读版。同学能看总表，还不能在网页上投稿。";
  if (mode === "demo") status = "这台电脑正处于试用。换一台设备就看不到这些投稿。";
  if (mode === "remote" && state.remoteOk && !state.usingBackup) status = "数据库已接通。同学看到的是线上总表，投稿会进审核。";
  if (mode === "remote" && state.remoteOk && state.usingBackup) status = "数据库还是空的。同学暂时看到仓库里的备份，导入之后网页上的修改才会同步。";
  if (mode === "remote" && !state.remoteOk) status = "配置了数据库，但这次没连上。同学暂时看到仓库里的备份。";
  return h("article", { class: "prose" },
    h("h2", null, "站点维护"),
    h("p", null, "这一页给维护者。同学看活动，回到快报就行。"),
    h("p", null, status),
    state.settingsError ? h("p", null, `设置表读失败：${state.settingsError}`) : null,
    state.session?.role === "admin" ? importPanel() : null,
    mode === "remote" ? null : h("div", { class: "panel" },
      h("h2", null, "先在自己电脑上走一遍"),
      h("p", null, "试用口令写在 js/config.js，只影响这台浏览器。部员口令默认 member，管理员口令默认 kechuang-admin。"),
      h("div", { class: "row-actions" },
        mode === "demo" ? h("button", { type: "button", class: "ghost", onClick: clearDemo }, "清空试用数据") : h("button", { type: "button", class: "primary", onClick: startDemo }, "在这台电脑上试用"))),
    h("h2", null, "开通真正的投稿和审核"),
    h("ol", null,
      h("li", null, "在 supabase.com 新建一个免费项目。"),
      h("li", null, "Authentication → Email，关掉 Confirm email。"),
      h("li", null, "打开 SQL Editor，把 supabase/schema.sql 末尾的邮箱改成管理员邮箱，整段运行。"),
      h("li", null, "Project Settings → API，复制 Project URL 和 anon public key，填进 js/config.js。不要填 service_role。"),
      h("li", null, "把「网站」文件夹单独推成 GitHub 仓库，Pages 选 main 分支的根目录。"),
      h("li", null, "用管理员邮箱在网页上注册，打开审核，导入现有总表。")),
    h("p", null, "部员自己注册就是使用者。后加的管理员，把邮箱写入 admin_emails 之后，再在 SQL Editor 执行文件开头那句 update。详细说明在仓库 README.md。"));
}

function viewMissing() {
  return h("section", { class: "panel" },
    h("h2", null, "没有这个页面"),
    h("a", { class: "button", href: "#/" }, "回快报"));
}

function canWrite() {
  return state.backend?.mode === "remote" || state.backend?.mode === "demo";
}

function closedPanel(title) {
  return h("section", { class: "panel" },
    h("h2", null, title),
    h("p", null, "总表已经可以看。投稿和审核还要维护者接通数据库；接通之前，提交的内容到不了管理员那里。"),
    h("p", null, h("a", { href: "#/maintain" }, "站点维护"), "里可以先在这台电脑上试用整套流程。"));
}

function loginPanel() {
  if (state.backend.mode === "demo") {
    return h("div", { class: "split" },
      demoBox("user", "部员投稿", "登录后提交的活动进入这台电脑上的审核队列。"),
      demoBox("admin", "管理员", "可以审核、直接收录，也可以改已经公开的活动。"));
  }
  return h("div", { class: "panel" },
    h("div", { class: "row-actions" },
      h("button", { type: "button", class: state.authTab === "in" ? "chip on" : "chip", onClick: () => { state.authTab = "in"; render(); } }, "登录"),
      h("button", { type: "button", class: state.authTab === "up" ? "chip on" : "chip", onClick: () => { state.authTab = "up"; render(); } }, "注册")),
    state.authTab === "up" ? authForm("up") : authForm("in"));
}

function demoBox(as, title, text) {
  const error = h("p", { class: "error" });
  return h("form", { class: "panel", onSubmit: async (event) => {
    event.preventDefault();
    const data = new FormData(event.target);
    try {
      state.session = await state.backend.signIn({ name: data.get("name"), password: data.get("password"), as });
      await finish(as === "admin" ? "已用管理员身份进入试用。" : "已登录，可以投稿了。", as === "admin" ? "/admin" : "/submit");
    } catch (err) {
      error.textContent = humanize(err);
    }
  } },
  h("h2", null, title),
  h("p", { class: "hint" }, text),
  h("label", null, "姓名", h("input", { name: "name", autocomplete: "name", required: true })),
  h("label", null, "口令", h("input", { name: "password", type: "password", autocomplete: "current-password", required: true })),
  error,
  h("button", { type: "submit", class: "primary" }, "进入"));
}

function authForm(kind) {
  const error = h("p", { class: "error" });
  const signingUp = kind === "up";
  return h("form", { onSubmit: async (event) => {
    event.preventDefault();
    const data = new FormData(event.target);
    const email = String(data.get("email") || "").trim();
    const password = String(data.get("password") || "");
    const name = String(data.get("name") || "").trim();
    if (signingUp && name.length < 2) { error.textContent = "请填写姓名，收录后会计入收集人。"; return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { error.textContent = "请填写有效邮箱。"; return; }
    if (password.length < 6) { error.textContent = "密码至少 6 位。"; return; }
    if (signingUp && password !== data.get("password2")) { error.textContent = "两次密码不一致。"; return; }
    try {
      state.session = signingUp
        ? await state.backend.signUp({ name, email, password })
        : await state.backend.signIn({ email, password });
      const admin = state.session.role === "admin";
      await finish(admin ? "已登录，你是管理员。" : "已登录。", admin ? "/admin" : "/submit");
    } catch (err) {
      error.textContent = humanize(err);
    }
  } },
  signingUp ? h("label", null, "姓名", h("input", { name: "name", autocomplete: "name" })) : null,
  h("label", null, "邮箱", h("input", { name: "email", type: "email", autocomplete: "username" })),
  h("label", null, "密码", h("input", { name: "password", type: "password", autocomplete: signingUp ? "new-password" : "current-password" })),
  signingUp ? h("label", null, "再输入一次密码", h("input", { name: "password2", type: "password", autocomplete: "new-password" })) : null,
  signingUp ? h("p", { class: "hint" }, "建议用南大邮箱。注册成功后即可投稿。") : null,
  error,
  h("button", { type: "submit", class: "primary" }, signingUp ? "注册" : "登录"));
}

function importPanel() {
  if (state.backend.mode !== "remote" || !state.remoteOk || !state.usingBackup || state.session?.role !== "admin") return null;
  return h("section", { class: "panel emphasis" },
    h("h2", null, "先导入现有总表"),
    h("p", null, `同学现在看到的是仓库备份。把这 ${state.seed.length} 条写进数据库之后，审核和修改才会同步给所有人。`),
    h("div", { class: "row-actions" },
      h("button", { type: "button", class: "primary", onClick: doImport }, "导入现有总表"),
      h("button", { type: "button", class: "ghost", onClick: doSkip }, "不导入，从空白开始")));
}

async function doImport() {
  if (!window.confirm(`把现有 ${state.seed.length} 条活动写入数据库？`)) return;
  try {
    await state.backend.importSeed();
    await finish("总表已导入。之后的收录和修改会同步给同学。", "/admin");
  } catch (error) {
    notify(humanize(error), "bad");
  }
}

async function doSkip() {
  if (!window.confirm("从空白开始后，同学将暂时看不到这 24 条旧活动，直到有新内容被收录。")) return;
  try {
    await state.backend.skipSeed();
    await finish("已改为从空白开始。", "/admin");
  } catch (error) {
    notify(humanize(error), "bad");
  }
}

function clearDemo() {
  state.backend.reset?.();
  location.reload();
}

function adminPane() {
  if (state.adminTab === "stats") {
    const rows = collectorStats(state.activities, state.submissions);
    return h("div", null,
      h("p", { class: "hint" }, "已公开按总表里的收集人计数，含从旧表导入的条目。待审核还没计入已公开，退回的不计入。"),
      rows.length ? h("table", { class: "sheet slim" },
        h("thead", null, h("tr", null, ["收集人", "已公开", "待审核"].map((name) => h("th", null, name)))),
        h("tbody", null, rows.map((row) => h("tr", null,
          h("td", null, row.name),
          h("td", null, String(row.published)),
          h("td", null, String(row.pending)))))) : h("p", { class: "empty" }, "还没有可统计的条目。"));
  }
  if (state.adminTab === "manage") {
    return h("div", null,
      h("input", {
        type: "search",
        placeholder: "在全部活动里找，包括已下架",
        value: state.adminQuery,
        onInput: (event) => {
          state.adminQuery = event.target.value;
          document.getElementById("admin-list")?.replaceWith(manageList());
        },
      }),
      manageList());
  }
  const wanted = state.adminTab === "done" ? ["approved", "rejected"] : ["pending"];
  const list = state.submissions.filter((item) => wanted.includes(item.status));
  if (!list.length) return h("p", { class: "empty" }, state.adminTab === "pending" ? "没有待审核的投稿。" : "还没有处理过的投稿。");
  return h("div", { class: "cards" }, list.map((sub) => submissionCard(sub, true)));
}

function manageList() {
  const query = state.adminQuery.trim().toLowerCase();
  const items = state.activities.filter((item) => !query || `${item.title} ${item.collector}`.toLowerCase().includes(query));
  return h("div", { id: "admin-list" }, items.map((item) => h("div", { class: "manage-row" },
    h("div", null,
      stars(item.importance),
      item.archived ? h("span", { class: "pill muted" }, "已下架") : null,
      " ",
      h("a", { href: `#/activity/${encodeURIComponent(item.id)}` }, item.title),
      h("div", { class: "hint" }, item.collector || "未署名")),
    h("button", { type: "button", class: "ghost", onClick: () => openEditor(item, "edit") }, "编辑"))));
}

function submissionCard(sub, admin) {
  const label = { pending: "待审核", approved: "已收录", rejected: "已退回" }[sub.status] || sub.status;
  const actions = [];
  if (admin && sub.status === "pending") {
    actions.push(
      h("button", { type: "button", class: "primary", onClick: () => quickApprove(sub) }, "收录"),
      h("button", { type: "button", class: "ghost", onClick: () => openEditor(sub, "approve") }, "修改后收录"),
      h("button", { type: "button", class: "danger", onClick: () => openReject(sub) }, "退回"),
    );
  }
  if (!admin && sub.status === "pending") {
    actions.push(h("button", { type: "button", class: "ghost", onClick: () => openEditor(sub, "revise") }, "修改"));
  }
  if (!admin && sub.status === "rejected") {
    actions.push(h("button", { type: "button", class: "ghost", onClick: () => reuseSubmission(sub) }, "按这条重填"));
  }
  if (sub.activityId) actions.push(h("a", { class: "button", href: `#/activity/${encodeURIComponent(sub.activityId)}` }, "查看公开页"));
  return h("article", { class: "card" },
    h("div", { class: "card-top" }, h("span", { class: `pill ${sub.status}` }, label), stars(sub.importance)),
    h("h2", null, sub.title),
    h("p", { class: "audience" }, sub.audience || ""),
    h("p", { class: "when" }, h("span", { class: "k" }, "报名截止"), sub.deadline || "未注明"),
    sub.highlight ? h("p", { class: "highlight" }, sub.highlight) : null,
    h("p", { class: "hint" }, [sub.collector, formatTime(sub.createdAt), admin ? sub.submitterEmail : ""].filter(Boolean).join(" · ")),
    sub.reviewNote ? h("p", { class: "review-note" }, `退回原因：${sub.reviewNote}`) : null,
    h("div", { class: "card-actions" }, ...actions));
}

function formatTime(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}.${date.getMonth() + 1}.${date.getDate()}`;
}

function reuseSubmission(sub) {
  state.prefill = pickActivity(sub);
  go("/submit");
}

let locking = false;

async function quickApprove(sub) {
  if (locking) return;
  const fields = pickActivity(sub);
  const errors = validateActivity(fields);
  if (Object.keys(errors).length) {
    openEditor(sub, "approve").showErrors(errors);
    return;
  }
  const similar = findSimilar(sub.title, state.activities);
  if (similar.length && !window.confirm(`总表里已有相近活动：${similar[0].title}。仍然收录？`)) return;
  locking = true;
  try {
    await state.backend.approve(sub.id, fields);
    await finish("已收录到总表。", "/admin");
  } catch (error) {
    notify(humanize(error), "bad");
  } finally {
    locking = false;
  }
}

function blankActivity() {
  return {
    title: "",
    organizer: "",
    tags: [],
    audience: "",
    start: "",
    end: "",
    deadline: "",
    place: "",
    signup: "",
    sourceUrl: "",
    highlight: "",
    collector: state.session?.name || "",
    importance: 0,
    sinceIssue: null,
  };
}

function buildForm(initial, options) {
  const selected = new Set(initial.tags || []);
  let importance = Number(initial.importance) || 0;
  const root = h("div", { class: "form-grid" });
  const formError = h("p", { class: "error span-2" });

  function textField(name, label, value, opts = {}) {
    const control = h(opts.rows ? "textarea" : "input", {
      name,
      value: value || "",
      placeholder: opts.placeholder || "",
      readOnly: !!opts.readOnly,
      rows: opts.rows ? String(opts.rows) : null,
    });
    const error = h("p", { class: "error", "data-error-for": name });
    const wrap = h("label", { class: opts.wide ? "span-2" : "" },
      h("span", { class: opts.required ? "req" : "" }, label),
      control,
      opts.hint || null,
      error);
    return { wrap, control };
  }

  const title = textField("title", "活动名称", initial.title, { required: true, wide: true });
  const similar = h("p", { class: "similar span-2" });
  title.control.addEventListener("input", () => {
    const hits = findSimilar(title.control.value, state.activities, options.exceptId);
    similar.textContent = hits.length ? `总表里已有相近活动：${hits.map((item) => item.title).join("、")}。确认不是重复的再提交。` : "";
  });
  const organizer = textField("organizer", "主办方", initial.organizer, { placeholder: "没有就留空" });
  const collector = textField("collector", "收集人", options.lockCollector ? (state.session?.name || initial.collector) : (initial.collector || ""), {
    required: true,
    readOnly: options.lockCollector,
    hint: h("span", { class: "hint" }, options.lockCollector ? "公开后会计在你的名下。" : "可以改成实际提供消息的人。"),
  });
  const audience = textField("audience", "面向对象", initial.audience, { required: true, wide: true, rows: 2, placeholder: "例如：计科本科生、2027 届" });
  const start = textField("start", "开始时间", initial.start, { placeholder: "没有就留空" });
  const end = textField("end", "结束时间", initial.end, { placeholder: "没有就留空" });
  const deadline = textField("deadline", "报名截止", initial.deadline, {
    required: true,
    wide: true,
    placeholder: "例如 2026年12月6日 23:59；没有就写「无需报名」或「未给出截止日期」",
  });
  const place = textField("place", "地点 / 线上入口", initial.place, { wide: true, rows: 2 });
  const signup = textField("signup", "报名方式", initial.signup, { wide: true, rows: 3, hint: h("span", { class: "hint" }, "和原文链接至少填一项。") });
  const sourceUrl = textField("sourceUrl", "原文链接", initial.sourceUrl, { wide: true, rows: 2 });
  const counter = h("span", { class: "hint" }, "建议四十字左右，写客观事实");
  const highlight = textField("highlight", "一句话亮点", initial.highlight, { wide: true, rows: 3, hint: counter });
  highlight.control.addEventListener("input", () => {
    const count = highlight.control.value.trim().length;
    counter.textContent = count > 80 ? `${count} 字，海报上可以再短一点` : (count ? `${count} 字` : "建议四十字左右，写客观事实");
  });

  const tagButtons = [];
  const known = [...TAGS, ...(initial.tags || []).filter((tag) => !TAGS.includes(tag))];
  const tagBox = h("div", { class: "tags" });
  for (const tag of known) {
    const on = selected.has(tag);
    const button = h("button", {
      type: "button",
      class: on ? "chip on" : "chip",
      "data-tag": tag,
      "aria-pressed": on ? "true" : "false",
      onClick: () => {
        if (selected.has(tag)) selected.delete(tag);
        else selected.add(tag);
        const pressed = selected.has(tag);
        button.setAttribute("aria-pressed", pressed ? "true" : "false");
        button.classList.toggle("on", pressed);
      },
    }, tag);
    tagButtons.push(button);
    tagBox.append(button);
  }
  const tags = h("fieldset", { class: "field span-2" },
    h("legend", { class: "req" }, "类型标签"),
    tagBox,
    h("p", { class: "error", "data-error-for": "tags" }));

  const starButtons = [];
  const picker = h("div", { class: "star-pick", role: "radiogroup", "aria-label": "重要程度" });
  function paintStars() {
    starButtons.forEach((button, index) => button.classList.toggle("on", index < importance));
  }
  for (let i = 1; i <= 5; i += 1) {
    const button = h("button", {
      type: "button",
      class: "star",
      "aria-label": `${i} 星`,
      onClick: () => { importance = i; paintStars(); },
    }, "★");
    starButtons.push(button);
    picker.append(button);
  }
  paintStars();
  const importanceField = h("div", { class: "field" },
    h("span", { class: "req" }, "重要程度"),
    picker,
    h("span", { class: "hint" }, "四星、五星会优先放进海报重点。"),
    h("p", { class: "error", "data-error-for": "importance" }));
  const issue = options.showIssue
    ? textField("sinceIssue", "期号", initial.sinceIssue || "", { placeholder: "选填，例如 3" })
    : null;

  root.append(title.wrap, similar, organizer.wrap, collector.wrap, tags, audience.wrap, start.wrap, end.wrap, deadline.wrap, place.wrap, signup.wrap, sourceUrl.wrap, highlight.wrap, importanceField);
  if (issue) root.append(issue.wrap);
  root.append(formError);

  function read() {
    return {
      title: title.control.value.trim(),
      organizer: organizer.control.value.trim(),
      collector: collector.control.value.trim(),
      audience: audience.control.value.trim(),
      start: start.control.value.trim(),
      end: end.control.value.trim(),
      deadline: deadline.control.value.trim(),
      place: place.control.value.trim(),
      signup: signup.control.value.trim(),
      sourceUrl: sourceUrl.control.value.trim(),
      highlight: highlight.control.value.trim(),
      tags: [...selected],
      importance,
      sinceIssue: issue && issue.control.value.trim() ? Number(issue.control.value) : null,
    };
  }

  return {
    node: root,
    read,
    showErrors(errors) {
      for (const node of root.querySelectorAll("[data-error-for]")) {
        node.textContent = errors[node.dataset.errorFor] || "";
      }
    },
    showFormError(message) {
      formError.textContent = message || "";
    },
  };
}

async function saveNewSubmission(event, form) {
  event.preventDefault();
  const fields = form.read();
  const errors = validateActivity(fields);
  form.showErrors(errors);
  if (Object.keys(errors).length) return;
  const button = event.target.querySelector("button[type=submit]");
  button.disabled = true;
  try {
    await state.backend.submit(fields);
    state.prefill = null;
    await finish("已提交，等管理员审核。", "/mine");
  } catch (error) {
    form.showFormError(humanize(error));
    button.disabled = false;
  }
}

function openEditor(source, mode) {
  const dialog = document.getElementById("editor");
  if (dialog.open) dialog.close();
  const base = source ? { ...pickActivity(source), sinceIssue: source.sinceIssue } : blankActivity();
  if (mode === "publish") base.collector = state.session?.name || "";
  const form = buildForm(base, {
    lockCollector: mode === "revise" || (mode === "publish" && state.session?.role !== "admin"),
    showIssue: state.session?.role === "admin" && mode !== "revise",
    exceptId: mode === "edit" ? source.id : null,
  });
  const titles = { publish: "直接收录", edit: "编辑活动", revise: "修改投稿", approve: "修改后收录" };
  const labels = { publish: "公开到总表", edit: "保存", revise: "保存修改", approve: "收录" };
  const hints = {
    publish: "这条会马上出现在总表里。",
    revise: "保存后仍然要等管理员审核。",
    approve: "收录后同学就能在总表里看到。",
  };
  const actions = [
    h("button", { type: "submit", class: "primary" }, labels[mode]),
    h("button", { type: "button", class: "ghost", onClick: () => dialog.close() }, "取消"),
  ];
  if (mode === "edit") {
    actions.push(h("button", { type: "button", class: "ghost", onClick: () => toggleArchive(source, dialog) }, source.archived ? "重新公开" : "下架"));
    actions.push(h("button", { type: "button", class: "danger", onClick: () => removeActivity(source, dialog) }, "彻底删除"));
  }
  dialog.replaceChildren(h("form", { class: "panel", onSubmit: (event) => saveEditor(event, form, source, mode, dialog) },
    h("h2", null, titles[mode]),
    hints[mode] ? h("p", { class: "hint" }, hints[mode]) : null,
    form.node,
    h("div", { class: "row-actions" }, ...actions)));
  dialog.showModal();
  return form;
}

async function saveEditor(event, form, source, mode, dialog) {
  event.preventDefault();
  const fields = form.read();
  const errors = validateActivity(fields);
  form.showErrors(errors);
  if (Object.keys(errors).length) return;
  const button = event.target.querySelector("button[type=submit]");
  button.disabled = true;
  try {
    if (mode === "edit") await state.backend.upsertActivity({ ...fields, id: source.id, seq: source.seq, archived: source.archived });
    else if (mode === "publish") await state.backend.upsertActivity({ ...fields, seq: Date.now() });
    else if (mode === "revise") await state.backend.updateSubmission(source.id, fields);
    else await state.backend.approve(source.id, fields);
    dialog.close();
    const back = mode === "edit" ? `/activity/${source.id}` : routePath();
    const messages = { edit: "已保存。", publish: "已公开到总表。", revise: "修改已保存，仍在审核中。", approve: "已收录到总表。" };
    await finish(messages[mode], back);
  } catch (error) {
    form.showFormError(humanize(error));
    button.disabled = false;
  }
}

async function toggleArchive(source, dialog) {
  try {
    await state.backend.upsertActivity({ ...pickActivity(source), id: source.id, seq: source.seq, archived: !source.archived });
    dialog.close();
    await finish(source.archived ? "已重新公开。" : "已下架。同学默认看不到这条。", routePath());
  } catch (error) {
    notify(humanize(error), "bad");
  }
}

async function removeActivity(source, dialog) {
  if (!window.confirm("删除后总表和统计里都不再有这条，也不能撤销。")) return;
  try {
    await state.backend.deleteActivity(source.id);
    dialog.close();
    await finish("已删除。", route().name === "admin" ? "/admin" : "/");
  } catch (error) {
    notify(humanize(error), "bad");
  }
}

function openReject(sub) {
  const dialog = document.getElementById("rejector");
  if (dialog.open) dialog.close();
  const note = h("textarea", { rows: "4", placeholder: "例如：总表里已经有了，或截止时间还没写清。" });
  const error = h("p", { class: "error" });
  dialog.replaceChildren(h("form", { class: "panel", onSubmit: async (event) => {
    event.preventDefault();
    const text = note.value.trim();
    if (text.length < 2) {
      error.textContent = "请写一句退回原因，投稿人才能改。";
      return;
    }
    try {
      await state.backend.reject(sub.id, text);
      dialog.close();
      await finish("已退回。", "/admin");
    } catch (err) {
      error.textContent = humanize(err);
    }
  } },
  h("h2", null, "退回投稿"),
  h("p", null, sub.title),
  note,
  error,
  h("div", { class: "row-actions" },
    h("button", { type: "submit", class: "primary" }, "退回"),
    h("button", { type: "button", class: "ghost", onClick: () => dialog.close() }, "取消"))));
  dialog.showModal();
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = h("textarea", { value: text });
    area.style.position = "fixed";
    area.style.left = "-999px";
    document.body.append(area);
    area.select();
    document.execCommand("copy");
    area.remove();
  }
}

async function copyDigest() {
  const url = `${location.origin}${location.pathname}`;
  await copyText(digestText(state.activities, todayISO(), url));
  notify("临近提醒已复制，可以直接贴到年级群。");
}

async function copyLink(item) {
  const url = `${location.origin}${location.pathname}#/activity/${encodeURIComponent(item.id)}`;
  await copyText(url);
  notify("链接已复制。");
}

function downloadCsv() {
  const rows = visibleActivities(state.activities, state, todayISO());
  const blob = new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `科创活动快报-${todayISO()}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(link.href);
}

async function refreshData() {
  const backend = state.backend;
  state.settingsError = "";
  if (backend.mode === "remote") {
    try {
      const remoteRows = await backend.listActivities();
      let status = null;
      try {
        status = await backend.getSetting("seed_status");
      } catch (error) {
        state.settingsError = error.message || "";
      }
      state.remoteOk = true;
      state.remoteCount = remoteRows.length;
      state.seedStatus = status;
      state.loadError = "";
      if (remoteRows.length > 0 || status === "skipped") {
        state.activities = remoteRows;
        state.usingBackup = false;
      } else {
        state.activities = state.seed;
        state.usingBackup = true;
      }
    } catch (error) {
      state.remoteOk = false;
      state.usingBackup = true;
      state.activities = state.seed;
      state.loadError = humanize(error);
    }
  } else {
    state.remoteOk = false;
    state.usingBackup = false;
    state.activities = await backend.listActivities();
    state.loadError = "";
  }
  if (state.session && (backend.mode === "remote" || backend.mode === "demo")) {
    try {
      state.submissions = await backend.listSubmissions();
    } catch {
      state.submissions = [];
    }
  } else {
    state.submissions = [];
  }
}

async function boot() {
  state.config = window.BULLETIN_CONFIG || {};
  state.fileProtocol = location.protocol === "file:";
  const looked = inspectConfig(state.config);
  state.configError = looked?.error || "";
  try {
    state.seed = await loadSeed();
  } catch (error) {
    state.seed = [];
    state.seedError = error.message || "";
  }
  const demo = localStorage.getItem("bulletin.demo") === "1" && !looked?.url;
  state.backend = createBackend(state.config, { demo, seed: state.seed });
  try {
    state.session = await state.backend.init();
  } catch {
    state.session = null;
  }
  await refreshData();
  if (!state.activities.length && state.seedError && !state.fileProtocol) {
    state.loadError = "没有读到总表文件。";
  }
  for (const id of ["editor", "rejector"]) {
    const dialog = document.getElementById(id);
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close();
    });
  }
  window.addEventListener("hashchange", () => {
    render();
    window.scrollTo(0, 0);
  });
  render();
}

boot();
