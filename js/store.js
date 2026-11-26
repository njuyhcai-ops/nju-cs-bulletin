import { newId, pickActivity } from "./logic.js";

const DEMO_ACTIVITIES = "bulletin.demo.activities";
const DEMO_SUBMISSIONS = "bulletin.demo.submissions";
const DEMO_SESSION = "bulletin.demo.session";
const AUTH_KEY = "bulletin.auth";

export async function loadSeed() {
  const response = await fetch("data/activities.json");
  if (!response.ok) throw new Error("读不到 data/activities.json");
  const data = await response.json();
  return data.activities || [];
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function jwtRole(key) {
  const parts = key.split(".");
  if (parts.length < 2) return "";
  try {
    const padded = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const json = atob(padded);
    return JSON.parse(json).role || "";
  } catch {
    return "";
  }
}

export function inspectConfig(config) {
  const rawUrl = (config?.supabaseUrl || "").trim();
  const key = (config?.supabaseAnonKey || "").trim();
  if (!rawUrl || !key) return null;
  let url = rawUrl.replace(/\/rest\/v1\/?$/i, "").replace(/\/+$/, "");
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return { error: "bad_url" };
  }
  const local = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && local)) return { error: "bad_url" };
  const role = jwtRole(key);
  if (role === "service_role") return { error: "service_role" };
  if (role && role !== "anon") return { error: "bad_key" };
  return { url, key };
}

function activityColumns(fields, { withShelf = false } = {}) {
  const item = pickActivity(fields);
  const row = {
    title: item.title,
    organizer: item.organizer || null,
    tags: item.tags,
    audience: item.audience || null,
    start_text: item.start || null,
    end_text: item.end || null,
    deadline_text: item.deadline || null,
    place: item.place || null,
    signup: item.signup || null,
    source_url: item.sourceUrl || null,
    highlight: item.highlight || null,
    collector: item.collector || null,
    importance: item.importance,
    since_issue: item.sinceIssue,
  };
  if (withShelf) {
    row.archived = item.archived;
    row.seq = Number(fields.seq) || item.seq || Date.now();
  }
  return row;
}

function fromActivity(row) {
  return {
    id: row.id,
    seq: Number(row.seq) || 0,
    title: row.title || "",
    organizer: row.organizer || "",
    tags: row.tags || [],
    audience: row.audience || "",
    start: row.start_text || "",
    end: row.end_text || "",
    deadline: row.deadline_text || "",
    place: row.place || "",
    signup: row.signup || "",
    sourceUrl: row.source_url || "",
    highlight: row.highlight || "",
    collector: row.collector || "",
    importance: Number(row.importance) || 0,
    sinceIssue: row.since_issue == null ? null : Number(row.since_issue),
    archived: !!row.archived,
    createdAt: row.created_at || "",
    updatedAt: row.updated_at || "",
  };
}

function fromSubmission(row) {
  return {
    ...fromActivity(row),
    status: row.status,
    reviewNote: row.review_note || "",
    activityId: row.activity_id || null,
    submitterId: row.submitter_id || "",
    submitterEmail: row.submitter_email || "",
    submitterName: row.submitter_name || "",
    createdAt: row.created_at || "",
    reviewedAt: row.reviewed_at || "",
  };
}

function createReadonly(seed) {
  const deny = () => {
    throw new Error("投稿通道还没开通。");
  };
  return {
    mode: "readonly",
    configError: "",
    async init() {
      return null;
    },
    getSession() {
      return null;
    },
    async listActivities() {
      return clone(seed);
    },
    async listSubmissions() {
      return [];
    },
    async getSetting() {
      return null;
    },
    async signIn() {
      deny();
    },
    async signUp() {
      deny();
    },
    async signOut() {},
    async submit() {
      deny();
    },
    async updateSubmission() {
      deny();
    },
    async approve() {
      deny();
    },
    async reject() {
      deny();
    },
    async upsertActivity() {
      deny();
    },
    async deleteActivity() {
      deny();
    },
    async importSeed() {
      deny();
    },
    async skipSeed() {
      deny();
    },
  };
}

function createDemo(config, seed) {
  const readJson = (key, fallback) => {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    try {
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  };
  const readActivities = () => {
    const saved = localStorage.getItem(DEMO_ACTIVITIES);
    if (!saved) {
      const copy = clone(seed);
      localStorage.setItem(DEMO_ACTIVITIES, JSON.stringify(copy));
      return copy;
    }
    return JSON.parse(saved);
  };
  const writeActivities = (list) => localStorage.setItem(DEMO_ACTIVITIES, JSON.stringify(list));
  const readSubmissions = () => readJson(DEMO_SUBMISSIONS, []);
  const writeSubmissions = (list) => localStorage.setItem(DEMO_SUBMISSIONS, JSON.stringify(list));
  const session = () => readJson(DEMO_SESSION, null);

  return {
    mode: "demo",
    configError: "",
    async init() {
      return session();
    },
    getSession: session,
    async listActivities() {
      return readActivities();
    },
    async listSubmissions() {
      const current = session();
      const all = readSubmissions();
      if (!current) return [];
      if (current.role === "admin") return all;
      return all.filter((item) => item.submitterName === current.name);
    },
    async getSetting() {
      return "imported";
    },
    async signIn({ name, password, as }) {
      const trimmed = (name || "").trim();
      if (!trimmed) throw new Error("请填写姓名。");
      if (!password) throw new Error("请填写口令。");
      if (as === "user" && password === config.demoAdminPassword) {
        throw new Error("这是管理员口令，请用管理员入口。");
      }
      const ok = as === "admin"
        ? password === config.demoAdminPassword
        : password === config.demoMemberPassword;
      if (!ok) throw new Error("口令不对。");
      const next = { role: as === "admin" ? "admin" : "user", name: trimmed, email: "", id: "demo" };
      localStorage.setItem(DEMO_SESSION, JSON.stringify(next));
      return next;
    },
    async signUp(input) {
      return this.signIn({ ...input, as: "user" });
    },
    async signOut() {
      localStorage.removeItem(DEMO_SESSION);
    },
    async submit(fields) {
      const current = session();
      if (!current) throw new Error("请先登录。");
      const item = {
        ...pickActivity(fields),
        id: newId("sub-"),
        status: "pending",
        reviewNote: "",
        activityId: null,
        submitterName: current.name,
        submitterEmail: "",
        collector: current.role === "admin" ? (fields.collector || current.name) : current.name,
        createdAt: new Date().toISOString(),
      };
      const all = readSubmissions();
      all.unshift(item);
      writeSubmissions(all);
      return item;
    },
    async updateSubmission(id, fields) {
      const current = session();
      if (!current) throw new Error("请先登录。");
      const all = readSubmissions();
      const index = all.findIndex((item) => item.id === id);
      if (index < 0) throw new Error("找不到这条投稿。");
      const previous = all[index];
      if (current.role !== "admin") {
        if (previous.submitterName !== current.name || previous.status !== "pending") {
          throw new Error("只能修改自己还在审核中的投稿。");
        }
        all[index] = { ...previous, ...pickActivity(fields), status: "pending", collector: current.name };
      } else {
        all[index] = { ...previous, ...fields };
      }
      writeSubmissions(all);
      return all[index];
    },
    async approve(id, fields) {
      if (session()?.role !== "admin") throw new Error("需要管理员。");
      const activity = {
        ...pickActivity(fields),
        id: newId("act-"),
        archived: false,
        seq: Date.now(),
        createdAt: new Date().toISOString(),
      };
      const activities = readActivities();
      activities.push(activity);
      writeActivities(activities);
      await this.updateSubmission(id, {
        status: "approved",
        activityId: activity.id,
        reviewNote: "",
        reviewedAt: new Date().toISOString(),
      });
      return activity;
    },
    async reject(id, note) {
      if (session()?.role !== "admin") throw new Error("需要管理员。");
      return this.updateSubmission(id, {
        status: "rejected",
        reviewNote: note,
        reviewedAt: new Date().toISOString(),
      });
    },
    async upsertActivity(fields) {
      if (session()?.role !== "admin") throw new Error("需要管理员。");
      const activities = readActivities();
      if (fields.id) {
        const index = activities.findIndex((item) => item.id === fields.id);
        if (index < 0) throw new Error("找不到这条活动。");
        activities[index] = {
          ...activities[index],
          ...pickActivity(fields),
          id: fields.id,
          seq: fields.seq ?? activities[index].seq,
          archived: !!fields.archived,
          updatedAt: new Date().toISOString(),
        };
        writeActivities(activities);
        return activities[index];
      }
      const activity = {
        ...pickActivity(fields),
        id: newId("act-"),
        archived: !!fields.archived,
        seq: Date.now(),
        createdAt: new Date().toISOString(),
      };
      activities.push(activity);
      writeActivities(activities);
      return activity;
    },
    async deleteActivity(id) {
      if (session()?.role !== "admin") throw new Error("需要管理员。");
      writeActivities(readActivities().filter((item) => item.id !== id));
    },
    async importSeed() {
      throw new Error("试用模式直接使用这台电脑上的总表。");
    },
    async skipSeed() {
      throw new Error("试用模式不用这一步。");
    },
    reset() {
      localStorage.removeItem(DEMO_ACTIVITIES);
      localStorage.removeItem(DEMO_SUBMISSIONS);
      localStorage.removeItem(DEMO_SESSION);
    },
  };
}

function createRemote(remote, seed) {
  const { url, key } = remote;
  let tokens = null;
  let profile = null;

  async function api(path, { method = "GET", body, token, prefer } = {}) {
    const headers = {
      apikey: key,
      Authorization: `Bearer ${token || key}`,
    };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (prefer) headers.Prefer = prefer;
    const response = await fetch(`${url}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (response.status === 204) return null;
    const text = await response.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = { message: text };
      }
    }
    if (!response.ok) {
      const message = data?.error_description || data?.msg || data?.message || data?.error || response.statusText;
      const hint = data?.hint ? `（${data.hint}）` : "";
      const error = new Error(`${message}${hint}`);
      error.status = response.status;
      throw error;
    }
    return data;
  }

  function tokenBag(data) {
    if (!data) return null;
    if (data.access_token) return data;
    if (data.session?.access_token) return data.session;
    return null;
  }

  function saveTokens(data) {
    tokens = {
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_at: Date.now() + (data.expires_in || 3600) * 1000,
    };
    localStorage.setItem(AUTH_KEY, JSON.stringify(tokens));
  }

  async function refresh() {
    const data = await api("/auth/v1/token?grant_type=refresh_token", {
      method: "POST",
      body: { refresh_token: tokens.refresh_token },
    });
    saveTokens(data);
  }

  async function touch() {
    if (!tokens?.access_token) throw new Error("请先登录。");
    if (Date.now() > tokens.expires_at - 60000) await refresh();
  }

  async function loadProfile() {
    const user = await api("/auth/v1/user", { token: tokens.access_token });
    const rows = await api(`/rest/v1/profiles?id=eq.${user.id}&select=id,name,role`, {
      token: tokens.access_token,
    });
    const row = rows?.[0];
    if (!row) throw new Error("账号还没有档案。请确认 schema.sql 已经在 Supabase 里执行过。");
    profile = { id: user.id, email: user.email || "", name: row.name, role: row.role };
    return profile;
  }

  function asList(data) {
    if (!data) return [];
    return Array.isArray(data) ? data : [data];
  }

  return {
    mode: "remote",
    configError: "",
    getSession() {
      return profile;
    },
    async init() {
      const saved = JSON.parse(localStorage.getItem(AUTH_KEY) || "null");
      if (!saved?.refresh_token) return null;
      tokens = saved;
      try {
        if (Date.now() > (saved.expires_at || 0) - 60000) await refresh();
        return await loadProfile();
      } catch {
        tokens = null;
        profile = null;
        localStorage.removeItem(AUTH_KEY);
        return null;
      }
    },
    async listActivities() {
      const rows = await api("/rest/v1/activities?select=*&limit=1000");
      return asList(rows).map(fromActivity);
    },
    async listSubmissions() {
      if (!profile) return [];
      await touch();
      const rows = await api("/rest/v1/submissions?select=*&order=created_at.desc&limit=1000", {
        token: tokens.access_token,
      });
      return asList(rows).map(fromSubmission);
    },
    async getSetting(name) {
      const rows = await api(`/rest/v1/settings?key=eq.${encodeURIComponent(name)}&select=value`);
      return rows?.[0]?.value || null;
    },
    async setSetting(name, value) {
      await touch();
      await api("/rest/v1/settings?on_conflict=key", {
        method: "POST",
        token: tokens.access_token,
        prefer: "resolution=merge-duplicates,return=minimal",
        body: { key: name, value },
      });
    },
    async signIn({ email, password }) {
      const data = await api("/auth/v1/token?grant_type=password", {
        method: "POST",
        body: { email: email.trim(), password },
      });
      saveTokens(data);
      return loadProfile();
    },
    async signUp({ name, email, password }) {
      const data = await api("/auth/v1/signup", {
        method: "POST",
        body: { email: email.trim(), password, data: { name: name.trim() } },
      });
      const bag = tokenBag(data);
      if (!bag) {
        const error = new Error("CONFIRM");
        error.code = "confirm";
        throw error;
      }
      saveTokens(bag);
      return loadProfile();
    },
    async signOut() {
      try {
        if (tokens?.access_token) await api("/auth/v1/logout", { method: "POST", token: tokens.access_token });
      } catch {
        // 本地退出即可，远端退出失败不影响下一次登录。
      }
      tokens = null;
      profile = null;
      localStorage.removeItem(AUTH_KEY);
    },
    async submit(fields) {
      await touch();
      const rows = await api("/rest/v1/submissions", {
        method: "POST",
        token: tokens.access_token,
        prefer: "return=representation",
        body: {
          id: newId("sub-"),
          submitter_id: profile.id,
          status: "pending",
          ...activityColumns(fields),
        },
      });
      return fromSubmission(asList(rows)[0]);
    },
    async updateSubmission(id, fields) {
      await touch();
      const patch = fields.status
        ? {
            status: fields.status,
            review_note: fields.reviewNote ?? null,
            activity_id: fields.activityId ?? null,
            reviewed_at: fields.reviewedAt ?? null,
          }
        : activityColumns(fields);
      const rows = await api(`/rest/v1/submissions?id=eq.${encodeURIComponent(id)}`, {
        method: "PATCH",
        token: tokens.access_token,
        prefer: "return=representation",
        body: patch,
      });
      return fromSubmission(asList(rows)[0]);
    },
    async approve(id, fields) {
      const activity = await this.upsertActivity({ ...pickActivity(fields), archived: false, seq: Date.now() });
      await this.updateSubmission(id, {
        status: "approved",
        activityId: activity.id,
        reviewNote: "",
        reviewedAt: new Date().toISOString(),
      });
      return activity;
    },
    async reject(id, note) {
      return this.updateSubmission(id, {
        status: "rejected",
        reviewNote: note,
        reviewedAt: new Date().toISOString(),
      });
    },
    async upsertActivity(fields) {
      await touch();
      if (fields.id) {
        const rows = await api(`/rest/v1/activities?id=eq.${encodeURIComponent(fields.id)}`, {
          method: "PATCH",
          token: tokens.access_token,
          prefer: "return=representation",
          body: activityColumns(fields, { withShelf: true }),
        });
        return fromActivity(asList(rows)[0]);
      }
      const rows = await api("/rest/v1/activities", {
        method: "POST",
        token: tokens.access_token,
        prefer: "return=representation",
        body: { id: newId("act-"), ...activityColumns(fields, { withShelf: true }) },
      });
      return fromActivity(asList(rows)[0]);
    },
    async deleteActivity(id) {
      await touch();
      await api(`/rest/v1/activities?id=eq.${encodeURIComponent(id)}`, {
        method: "DELETE",
        token: tokens.access_token,
      });
    },
    async importSeed() {
      await touch();
      const existing = await this.listActivities();
      if (existing.length) throw new Error("数据库里已经有活动，没有重复导入。");
      const rows = seed.map((item) => ({ id: item.id, ...activityColumns(item, { withShelf: true }), seq: item.seq }));
      await api("/rest/v1/activities", {
        method: "POST",
        token: tokens.access_token,
        prefer: "return=minimal",
        body: rows,
      });
      await this.setSetting("seed_status", "imported");
    },
    async skipSeed() {
      await this.setSetting("seed_status", "skipped");
    },
  };
}

export function createBackend(config, { demo, seed }) {
  const remote = inspectConfig(config);
  if (remote?.error) return Object.assign(createReadonly(seed), { configError: remote.error });
  if (remote?.url) return createRemote(remote, seed);
  if (demo) return createDemo(config, seed);
  return createReadonly(seed);
}
