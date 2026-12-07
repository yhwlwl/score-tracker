import { aiReleaseCapabilities } from '../_shared/ai-release.ts';
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { examReflection } from "./reflection.ts";
import "../_shared/question-types.js";
import { achievements } from "./achievements.ts";
import "../_shared/exam-goals.js";
const examGoals = (globalThis as any).ScoreExamGoals;

const db = createClient(
  Deno.env.get("SUPABASE_URL") ?? "",
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
  { auth: { persistSession: false, autoRefreshToken: false } }
);
const DEF = [
  { name: "语文", default_max: 150, sort_order: 1 },
  { name: "数学", default_max: 150, sort_order: 2 },
  { name: "英语", default_max: 150, sort_order: 3 },
  { name: "物理", default_max: 100, sort_order: 4 },
  { name: "历史", default_max: 100, sort_order: 5 },
  { name: "化学", default_max: 100, sort_order: 6 },
  { name: "生物", default_max: 100, sort_order: 7 },
  { name: "地理", default_max: 100, sort_order: 8 },
  { name: "政治", default_max: 100, sort_order: 9 },
];
const CORE = ["语文", "数学", "英语"];
const BUILTIN_CORE = "语数外";
const BUILTIN_FOUR = "语数外 + 物理/历史（四科）";
const BUILTIN_SIX = "语数外 + 所选科（六科）";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const out = (data: any, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { ...cors, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
async function sha(v: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const PW_V2_ITERS = 100000;
async function pbkdf2Bits(pw: string, salt: Uint8Array, iters: number) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(
    await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations: iters }, key, 256)
  );
}
async function hashPasswordV2(pw: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const got = await pbkdf2Bits(pw, salt, PW_V2_ITERS);
  const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
  return `v2$${PW_V2_ITERS}$${b64(salt)}$${b64(got)}`;
}
async function verifyPasswordV2(storedHash: string, pw: string) {
  try {
    const parts = storedHash.split("$");
    if (parts[0] !== "v2" || parts.length !== 4) return false;
    const iters = Number(parts[1]);
    if (!Number.isInteger(iters) || iters < 1 || iters > 1000000) return false;
    const salt = Uint8Array.from(atob(parts[2]), (c) => c.charCodeAt(0));
    const want = Uint8Array.from(atob(parts[3]), (c) => c.charCodeAt(0));
    const got = await pbkdf2Bits(pw, salt, iters);
    if (got.length !== want.length) return false;
    let diff = 0;
    for (let i = 0; i < got.length; i++) diff |= got[i] ^ want[i];
    return diff === 0;
  } catch {
    return false;
  }
}
const newPasswordOk = (v: unknown): string | null =>
  typeof v === "string" && /^[\x21-\x7E]{6,20}$/.test(v) ? v : null;
async function auth(token: string) {
  if (!token) return null;
  const r = await db
    .from("score_tracker_users")
    .select("id,username,original_username,session_expires_at,exam_category_label,exam_category_options,participant_defaults")
    .eq("session_token_hash", await sha(token))
    .maybeSingle();
  if (r.error) throw r.error;
  const u = r.data;
  if (!u?.session_expires_at || new Date(u.session_expires_at).getTime() < Date.now()) return null;
  return u;
}
const score = (v: any) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= 99999 ? Math.round(n * 100) / 100 : null;
};
const pint = (v: any) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 10000000 ? n : null;
};
const pct = (v: any) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? Math.round(n * 1000) / 1000 : null;
};
const text = (v: any, max = 40) => {
  const s = String(v ?? "").trim();
  return s && s.length <= max ? s : null;
};
const cleanSubjects = (v: any) =>
  Array.isArray(v) ? [...new Set(v.map((x) => text(x, 40)).filter(Boolean))] as string[] : [];

function participantPatch(raw: any) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || Object.keys(raw).length > 40) throw new Error("默认人数格式不正确");
  const patch: Record<string, Record<string, number | null>> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!(key === "total" || /^s:.{1,40}$/.test(key) || /^m:[0-9a-f-]{36}$/i.test(key))) throw new Error("默认人数项目不正确");
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("默认人数格式不正确");
    const row: Record<string, number | null> = {};
    for (const [scope, v] of Object.entries(value)) {
      if (scope !== "year" && scope !== "class") throw new Error("默认人数范围不正确");
      if (v === null || v === "") row[scope] = null;
      else {
        const n = (typeof v === "number" || typeof v === "string") ? pint(v) : null;
        if (n === null) throw new Error("参考人数请输入 1～10000000 的整数，或留空");
        row[scope] = n;
      }
    }
    if (Object.keys(row).length) patch[key] = row;
  }
  return patch;
}

async function saveParticipantDefaults(uid: string, patch: Record<string, Record<string, number | null>>, firstOnly = false) {
  // Compare-and-swap keeps simultaneous devices from discarding each other's settings.
  for (let attempt = 0; attempt < 3; attempt++) {
    const before = await db.from("score_tracker_users").select("participant_defaults").eq("id", uid).single();
    if (before.error) throw before.error;
    const current = before.data.participant_defaults || {}, next: any = { ...current };
    for (const [key, values] of Object.entries(patch)) {
      const row = { ...(next[key] || {}) };
      for (const [scope, value] of Object.entries(values)) {
        if (!firstOnly || (!Object.prototype.hasOwnProperty.call(row, scope) && value !== null)) row[scope] = value;
      }
      if (Object.keys(row).length) next[key] = row;
    }
    if (Object.keys(next).length > 200) throw new Error("默认人数项目过多，请联系管理员");
    if (JSON.stringify(next) === JSON.stringify(current)) return current;
    const saved = await db.from("score_tracker_users").update({ participant_defaults: next })
      .eq("id", uid).eq("participant_defaults", JSON.stringify(current)).select("participant_defaults").maybeSingle();
    if (saved.error) throw saved.error;
    if (saved.data) return saved.data.participant_defaults;
  }
  throw new Error("人数设置刚刚发生变化，请再保存一次");
}

async function subjects(uid: string) {
  let r = await db
    .from("score_tracker_subjects")
    .select("id,name,default_max,sort_order")
    .eq("user_id", uid)
    .order("sort_order");
  if (r.error) throw r.error;
  if (!r.data?.length) {
    r = await db
      .from("score_tracker_subjects")
      .insert(DEF.map((x) => ({ ...x, user_id: uid })))
      .select("id,name,default_max,sort_order");
    if (r.error) throw r.error;
  }
  return (r.data ?? []).map((x: any) => ({
    id: x.id,
    name: x.name,
    defaultMax: Number(x.default_max ?? 100),
    sortOrder: Number(x.sort_order ?? 0),
  }));
}
function classification(u: any) {
  const raw = Array.isArray(u.exam_category_options) ? u.exam_category_options : ["高一", "高二", "高三"];
  const options = [...new Set(raw.map((x: any) => String(x ?? "").trim()).filter(Boolean))].slice(0, 12);
  return { label: String(u.exam_category_label || "年级").trim() || "分类", options: options.length ? options : ["高一", "高二", "高三"] };
}
async function moduleRows(uid: string) {
  const r = await db
    .from("score_tracker_modules")
    .select("id,name,subjects,is_builtin,sort_order")
    .eq("user_id", uid)
    .order("sort_order");
  if (r.error) throw r.error;
  return r.data ?? [];
}
async function ensureModules(uid: string, configured: any[]) {
  let rows = await moduleRows(uid);
  if (!rows.length) {
    const names = configured.map((x) => x.name),
      has = (s: string) => names.includes(s);
    const primary = !has("物理") && has("历史") ? "历史" : "物理";
    const extras = [primary, "化学", "生物", "历史", "政治", "地理", "物理"]
      .filter((x: string, i: number, a: string[]) => has(x) && a.indexOf(x) === i)
      .slice(0, 3);
    while (extras.length < 3) {
      const next = names.find((x) => !CORE.includes(x) && !extras.includes(x));
      if (!next) break;
      extras.push(next);
    }
    const defs = [
      { name: BUILTIN_CORE, subjects: CORE, is_builtin: true, sort_order: 1 },
      { name: BUILTIN_FOUR, subjects: [...CORE, primary], is_builtin: true, sort_order: 2 },
      { name: BUILTIN_SIX, subjects: [...CORE, ...extras.slice(0, 3)], is_builtin: true, sort_order: 3 },
    ];
    const ins = await db
      .from("score_tracker_modules")
      .insert(defs.map((x) => ({ ...x, user_id: uid })))
      .select("id,name,subjects,is_builtin,sort_order");
    if (ins.error && ins.error.code !== "23505") throw ins.error;
    rows = await moduleRows(uid);
  }
  return rows.map((x: any) => ({
    id: x.id,
    name: x.name,
    subjects: cleanSubjects(x.subjects),
    isBuiltin: !!x.is_builtin,
    sortOrder: Number(x.sort_order || 0),
  }));
}

async function list(user: any, goalAware = false) {
  const [configured, er, goalRes] = await Promise.all([
    subjects(user.id),
    db
      .from("score_tracker_exams")
      .select(
        "id,name,exam_date,end_date,total_rank,total_participants,total_class_rank,total_class_participants,total_year_position_percent,total_class_position_percent,total_actual_score,total_raw_score,is_hidden,grade_level,created_at,updated_at,city_rank,city_participants,district_rank,district_participants,averages,reflection,reflection_revision,reflection_updated_at,exam_goals,question_type_scores"
      )
      .eq("user_id", user.id)
      .order("exam_date")
      .order("created_at"),
    getGoal(user.id).catch(() => ({ goal: null })),
  ]);
  if (er.error) throw er.error;
  const ids = (er.data ?? []).map((e: any) => e.id);
  const modulesRequest = ensureModules(user.id, configured);
  let rows: any[] = [],
    examModules: any[] = [];
  const [modules, scoreResults] = await Promise.all([
    modulesRequest,
    ids.length ? Promise.all([
      db
        .from("score_tracker_scores")
        .select(
          "id,exam_id,subject,target_score,actual_score,raw_score,max_score,raw_max_score,rank_position,participant_count,class_rank_position,class_participant_count,year_position_percent,class_position_percent,exclude_from_total"
        )
        .eq("user_id", user.id)
        .in("exam_id", ids),
      db
        .from("score_tracker_exam_modules")
        .select("exam_id,module_id,sort_order,ranks")
        .eq("user_id", user.id)
        .in("exam_id", ids)
        .order("sort_order"),
    ]) : Promise.resolve(null),
  ]);
  if (scoreResults) {
    const [sr, mr] = scoreResults;
    if (sr.error) throw sr.error;
    if (mr.error) throw mr.error;
    rows = sr.data ?? [];
    examModules = mr.data ?? [];
  }
  const exams = (er.data ?? []).map((e: any) => {
    const scores = Object.fromEntries(
      rows
        .filter((r) => r.exam_id === e.id)
        .map((r) => [
          r.subject,
          {
            target: r.target_score === null ? null : Number(r.target_score),
            actual: r.actual_score === null ? null : Number(r.actual_score),
            raw: r.raw_score === null ? null : Number(r.raw_score),
            max: Number(r.max_score ?? 100),
            rawMax: Number(r.raw_max_score ?? r.max_score ?? 100),
            rank: r.rank_position === null ? null : Number(r.rank_position),
            participants: r.participant_count === null ? null : Number(r.participant_count),
            classRank: r.class_rank_position === null ? null : Number(r.class_rank_position),
            classParticipants: r.class_participant_count === null ? null : Number(r.class_participant_count),
            yearPositionPercent: r.year_position_percent === null ? null : Number(r.year_position_percent),
            classPositionPercent: r.class_position_percent === null ? null : Number(r.class_position_percent),
            excludeFromTotal: !!r.exclude_from_total,
          },
        ])
    );
    const mine = examModules.filter((x) => x.exam_id === e.id);
    const moduleIds = mine.map((x) => x.module_id);
    // 组合排名：云端 ranks 有值就用，无则返回空对象，前端会回退到本地缓存
    const moduleRanks: any = {};
    for (const x of mine) {
      if (x.ranks && typeof x.ranks === "object") moduleRanks[x.module_id] = x.ranks;
    }
    return {
      ...e,
      is_hidden: !!e.is_hidden,
      total_rank: e.total_rank === null ? null : Number(e.total_rank),
      total_participants: e.total_participants === null ? null : Number(e.total_participants),
      total_class_rank: e.total_class_rank === null ? null : Number(e.total_class_rank),
      total_class_participants: e.total_class_participants === null ? null : Number(e.total_class_participants),
      total_year_position_percent: e.total_year_position_percent === null ? null : Number(e.total_year_position_percent),
      total_class_position_percent: e.total_class_position_percent === null ? null : Number(e.total_class_position_percent),
      total_actual_score: e.total_actual_score === null ? null : Number(e.total_actual_score),
      total_raw_score: e.total_raw_score === null ? null : Number(e.total_raw_score),
      cityRank: e.city_rank === null || e.city_rank === undefined ? null : Number(e.city_rank),
      cityParticipants: e.city_participants === null || e.city_participants === undefined ? null : Number(e.city_participants),
      districtRank: e.district_rank === null || e.district_rank === undefined ? null : Number(e.district_rank),
      districtParticipants: e.district_participants === null || e.district_participants === undefined ? null : Number(e.district_participants),
      moduleIds,
      moduleRanks,
      scores,
    };
  });
  return {
    user: { id: user.id, username: user.username, originalUsername: user.original_username || user.username },
    subjects: configured,
    examGoalVersion: 1,
    classification: classification(user),
    participantDefaults: user.participant_defaults || {},
    modules,
    exams: goalAware ? exams : exams.filter((e:any)=>!examGoals.pending(e)),
    goal: goalRes && goalRes.goal ? goalRes.goal : null,
  };
}

async function saveClass(uid: string, raw: any) {
  const label = text(raw?.label, 16);
  if (!label) return { error: "分类名称请输入 1～16 个字符", status: 400 };
  if (!Array.isArray(raw?.options)) return { error: "分类选项格式不正确", status: 400 };
  const options = raw.options.map((x: any) => String(x ?? "").trim()).filter(Boolean);
  if (options.length < 1 || options.length > 12) return { error: "分类选项需保持在 1～12 个", status: 400 };
  if (options.some((x: string) => x.length > 20)) return { error: "每个分类名称不能超过 20 个字符", status: 400 };
  if (new Set(options).size !== options.length) return { error: "分类名称不能重复", status: 400 };
  const r = await db
    .from("score_tracker_users")
    .update({ exam_category_label: label, exam_category_options: options, updated_at: new Date().toISOString() })
    .eq("id", uid);
  if (r.error) throw r.error;
  return { classification: { label, options } };
}
async function saveSubjects(uid: string, raw: any) {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 20) return { error: "科目数量需保持在 1～20 个", status: 400 };
  const seen = new Set<string>();
  const items = raw.map((item: any, i: number) => {
    const name = text(item?.name),
      max = score(item?.defaultMax);
    if (!name) throw new Error(`第 ${i + 1} 个科目名称不正确`);
    if (max === null || max <= 0) throw new Error(`${name} 的默认满分不正确`);
    if (seen.has(name)) throw new Error(`科目「${name}」重复了`);
    seen.add(name);
    return { name, default_max: max, sort_order: i + 1, user_id: uid };
  });
  const old = await db.from("score_tracker_subjects").select("id,name").eq("user_id", uid);
  if (old.error) throw old.error;
  for (const item of items) {
    const found = (old.data ?? []).find((x: any) => x.name === item.name);
    const r = found
      ? await db
          .from("score_tracker_subjects")
          .update({ default_max: item.default_max, sort_order: item.sort_order, updated_at: new Date().toISOString() })
          .eq("id", found.id)
          .eq("user_id", uid)
      : await db.from("score_tracker_subjects").insert(item);
    if (r.error) throw r.error;
  }
  const keep = items.map((x: any) => x.name),
    remove = (old.data ?? []).filter((x: any) => !keep.includes(x.name)).map((x: any) => x.id);
  if (remove.length) {
    const r = await db.from("score_tracker_subjects").delete().eq("user_id", uid).in("id", remove);
    if (r.error) throw r.error;
  }
  return { subjects: await subjects(uid) };
}
function rankErr(rank: number | null, n: number | null, label: string) {
  return rank !== null && n !== null && rank > n ? `${label}不能大于参考人数` : null;
}
// 组合排名清洗：只保留合法整数；带 label 提示的校验由调用方处理
function moduleRanksClean(raw: any) {
  const ranks: any = {};
  if (!raw || typeof raw !== "object") return ranks;
  const yr = pint(raw.yearRank),
    yn = pint(raw.yearParticipants),
    cr = pint(raw.classRank),
    cn = pint(raw.classParticipants);
  if (raw.yearRank !== "" && raw.yearRank != null && yr === null) throw new Error("组合年排名次请输入正整数");
  if (raw.yearParticipants !== "" && raw.yearParticipants != null && yn === null) throw new Error("组合年级人数请输入正整数");
  if (raw.classRank !== "" && raw.classRank != null && cr === null) throw new Error("组合班排名次请输入正整数");
  if (raw.classParticipants !== "" && raw.classParticipants != null && cn === null) throw new Error("组合班级人数请输入正整数");
  if (yr !== null && yn !== null && yr > yn) throw new Error("组合年排不能大于年级人数");
  if (cr !== null && cn !== null && cr > cn) throw new Error("组合班排不能大于班级人数");
  if (yr !== null) ranks.yearRank = yr;
  if (yn !== null) ranks.yearParticipants = yn;
  if (cr !== null) ranks.classRank = cr;
  if (cn !== null) ranks.classParticipants = cn;
  return ranks;
}

async function cleanAverages(uid: string, exam: any, rows: any[]) {
  const raw = exam.averages;
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || Object.keys(raw).length > 53) throw new Error("均分格式不正确");
  const moduleKeys = Object.keys(raw).filter((k) => k.startsWith("m:")).map((k) => k.slice(2));
  let modules: any[] = [];
  if (moduleKeys.length) {
    if (moduleKeys.some((id) => !Array.isArray(exam.moduleIds) || !exam.moduleIds.includes(id))) throw new Error("请先选择均分对应的组合");
    const res = await db.from("score_tracker_modules").select("id,name,subjects").eq("user_id", uid).in("id", moduleKeys);
    if (res.error) throw res.error;
    modules = res.data ?? [];
  }
  const cleaned: any = {};
  for (const [key, item] of Object.entries(raw)) {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error("均分格式不正确");
    const source: any = item;
    let selected: any[];
    if (key === "total") selected = rows.filter((r) => !r.exclude_from_total);
    else if (key.startsWith("s:")) selected = rows.filter((r) => r.subject === key.slice(2));
    else if (key.startsWith("m:")) {
      const mod = modules.find((m) => m.id === key.slice(2));
      if (!mod || !Array.isArray(mod.subjects) || mod.subjects.some((s: string) => !rows.some((r) => r.subject === s))) throw new Error("组合均分需要完整选择组合科目");
      selected = rows.filter((r) => mod.subjects.includes(r.subject));
    } else throw new Error("均分对应的科目不正确");
    if (!selected.length && !(key === "total" && score(exam.total_actual_score) !== null)) throw new Error("请先选择均分对应的科目");
    const max = selected.reduce((sum, r) => sum + r.max_score, 0);
    const entry: any = { basis: JSON.stringify(selected.map((r) => [r.subject, r.max_score]).sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)) };
    for (const scope of ["class", "year", "classMax", "yearMax", "undergraduate", "specialCutoff"]) {
      const v = source[scope];
      if (v === "" || v == null) continue;
      if ((typeof v !== "number" && typeof v !== "string") || !String(v).trim()) throw new Error("参考分数请输入有效数字");
      const n = score(v);
      if (n === null || Math.abs(Number(v) * 100 - Math.round(Number(v) * 100)) > 0.000001) throw new Error("参考分数请输入 0～99999，最多两位小数");
      if (!(key === "total" && score(exam.total_actual_score) !== null) && n > max) throw new Error((scope === "undergraduate" || scope === "specialCutoff" ? "分数线" : scope.endsWith("Max") ? "最高分" : "均分") + "不能超过对应科目的最终满分");
      entry[scope] = n;
    }
    const personal = key === "total" && score(exam.total_actual_score) !== null ? score(exam.total_actual_score) : selected.length && selected.every((r) => r.actual_score !== null) ? selected.reduce((sum, r) => sum + r.actual_score, 0) : null;
    for (const [highest, mean] of [["classMax","class"],["yearMax","year"]]) {
      if (entry[highest] === undefined) continue;
      if ((personal !== null && entry[highest] + 0.000001 < personal) || (entry[mean] !== undefined && entry[highest] < entry[mean])) throw new Error("最高分不能低于个人最终分或对应均分，请核对");
    }
    if (entry.classMax !== undefined && entry.yearMax !== undefined && entry.classMax > entry.yearMax) throw new Error("班级最高分不能高于年级最高分，请核对");
    if (["class","year","classMax","yearMax","undergraduate","specialCutoff"].some((k) => entry[k] !== undefined)) cleaned[key] = entry;
  }
  return cleaned;
}

async function saveExam(uid: string, exam: any) {
  const name = String(exam?.name ?? "").trim().slice(0, 60),
    date = String(exam?.exam_date ?? ""),
    category = String(exam?.grade_level ?? "").trim().slice(0, 20) || null;
  if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: "请填写考试名称和日期", status: 400 };
  const yr = pint(exam?.total_rank),
    yn = pint(exam?.total_participants),
    cr = pint(exam?.total_class_rank),
    cn = pint(exam?.total_class_participants),
    yp = pct(exam?.total_year_position_percent),
    cp = pct(exam?.total_class_position_percent),
    ta = score(exam?.total_actual_score),
    tr = score(exam?.total_raw_score);
  const cityR = pint(exam?.city_rank),
    cityN = pint(exam?.city_participants),
    distR = pint(exam?.district_rank),
    distN = pint(exam?.district_participants);
  if (exam?.city_rank !== "" && exam?.city_rank != null && cityR === null) return { error: "市排名请输入正整数", status: 400 };
  if (exam?.city_participants !== "" && exam?.city_participants != null && cityN === null) return { error: "市参考人数请输入正整数", status: 400 };
  if (exam?.district_rank !== "" && exam?.district_rank != null && distR === null) return { error: "区排名请输入正整数", status: 400 };
  if (exam?.district_participants !== "" && exam?.district_participants != null && distN === null) return { error: "区参考人数请输入正整数", status: 400 };
  const e0a = rankErr(cityR, cityN, "市排名"),
    e0b = rankErr(distR, distN, "区排名");
  if (e0a) return { error: e0a, status: 400 };
  if (e0b) return { error: e0b, status: 400 };
  const endDateRaw = String(exam?.end_date ?? "").trim();
  const endDate = endDateRaw ? (/^\d{4}-\d{2}-\d{2}$/.test(endDateRaw) ? endDateRaw : null) : null;
  if (endDateRaw && !endDate) return { error: "结束日期格式不正确", status: 400 };
  if (endDate && endDate < date) return { error: "结束日期不能早于开始日期", status: 400 };
  if (exam?.total_rank !== "" && exam?.total_rank != null && yr === null) return { error: "年级总排名请输入正整数", status: 400 };
  if (exam?.total_participants !== "" && exam?.total_participants != null && yn === null) return { error: "年级参考人数请输入正整数", status: 400 };
  if (exam?.total_class_rank !== "" && exam?.total_class_rank != null && cr === null) return { error: "班级总排名请输入正整数", status: 400 };
  if (exam?.total_class_participants !== "" && exam?.total_class_participants != null && cn === null) return { error: "班级参考人数请输入正整数", status: 400 };
  if (exam?.total_year_position_percent !== "" && exam?.total_year_position_percent != null && yp === null) return { error: "年级位比请输入 0～100", status: 400 };
  if (exam?.total_class_position_percent !== "" && exam?.total_class_position_percent != null && cp === null) return { error: "班级位比请输入 0～100", status: 400 };
  if (exam?.total_actual_score !== "" && exam?.total_actual_score != null && ta === null) return { error: "最终总分请输入有效数字", status: 400 };
  if (exam?.total_raw_score !== "" && exam?.total_raw_score != null && tr === null) return { error: "原始总分请输入有效数字", status: 400 };
  const e1 = rankErr(yr, yn, "年级总排名"),
    e2 = rankErr(cr, cn, "班级总排名");
  if (e1) return { error: e1, status: 400 };
  if (e2) return { error: e2, status: 400 };
  const requestedId = String(exam?.id ?? "");
  const rawModuleIds = Array.isArray(exam?.moduleIds)
    ? [...new Set<string>(exam.moduleIds.map((x: any) => String(x ?? "")).filter(Boolean))].slice(0, 12)
    : [];
  const moduleOwnership = () => rawModuleIds.length
    ? db.from("score_tracker_modules").select("id").eq("user_id", uid).in("id", rawModuleIds)
    : Promise.resolve({ data: [], error: null });
  const [templates, ownedExam, checkedModules] = await Promise.all([
    subjects(uid),
    requestedId ? db.from("score_tracker_exams").select("id,averages,exam_goals,total_rank,total_class_rank,total_year_position_percent,total_class_position_percent,total_actual_score,total_raw_score,city_rank,district_rank").eq("id", requestedId).eq("user_id", uid).maybeSingle() : Promise.resolve(null),
    moduleOwnership(),
  ]);
  const dm = new Map<string, number>(templates.map((x: any) => [x.name, x.defaultMax] as [string, number])),
    entries = exam?.scores && typeof exam.scores === "object" ? Object.entries(exam.scores) : [];
  if (entries.length > 40) return { error: "单次考试最多记录 40 个科目/模块", status: 400 };
  const seen = new Set<string>(),
    rows: any[] = [];
  for (const [rawName, rawValue] of entries) {
    const subject = text(rawName);
    if (!subject) return { error: "科目名称不能为空且不能超过 40 个字符", status: 400 };
    if (seen.has(subject)) return { error: `科目「${subject}」重复了`, status: 400 };
    seen.add(subject);
    const item: any = rawValue ?? {},
      target: number | null = score(item.target),
      raw: number | null = score(item.raw),
      max: number = score(item.max) ?? dm.get(subject) ?? 100,
      rawMax: number = score(item.rawMax) ?? max,
      syr: number | null = pint(item.rank),
      syn: number | null = pint(item.participants),
      scr: number | null = pint(item.classRank),
      scn: number | null = pint(item.classParticipants),
      syp: number | null = pct(item.yearPositionPercent),
      scp: number | null = pct(item.classPositionPercent);
    let actual: number | null = score(item.actual);
    if (actual === null && raw !== null && rawMax === max) actual = raw;
    if (max <= 0 || rawMax <= 0) return { error: `${subject} 的满分必须大于 0`, status: 400 };
    if (target !== null && target > max) return { error: `${subject}目标成绩不能超过最终满分 ${max}`, status: 400 };
    if (actual !== null && actual > max) return { error: `${subject}赋分/最终分不能超过最终满分 ${max}`, status: 400 };
    if (raw !== null && raw > rawMax) return { error: `${subject}原始分不能超过原始满分 ${rawMax}`, status: 400 };
    if (item.rank !== "" && item.rank != null && syr === null) return { error: `${subject}年排请输入正整数`, status: 400 };
    if (item.participants !== "" && item.participants != null && syn === null) return { error: `${subject}年级人数请输入正整数`, status: 400 };
    if (item.classRank !== "" && item.classRank != null && scr === null) return { error: `${subject}班排请输入正整数`, status: 400 };
    if (item.classParticipants !== "" && item.classParticipants != null && scn === null) return { error: `${subject}班级人数请输入正整数`, status: 400 };
    if (item.yearPositionPercent !== "" && item.yearPositionPercent != null && syp === null) return { error: `${subject}年级位比请输入 0～100`, status: 400 };
    if (item.classPositionPercent !== "" && item.classPositionPercent != null && scp === null) return { error: `${subject}班级位比请输入 0～100`, status: 400 };
    const yerr = rankErr(syr, syn ?? yn, `${subject}年排`),
      cerr = rankErr(scr, scn ?? cn, `${subject}班排`);
    if (yerr) return { error: yerr, status: 400 };
    if (cerr) return { error: cerr, status: 400 };
    rows.push({
      subject,
      target_score: target,
      raw_score: raw,
      actual_score: actual,
      max_score: max,
      raw_max_score: rawMax,
      rank_position: syr,
      participant_count: syn,
      class_rank_position: scr,
      class_participant_count: scn,
      year_position_percent: syp,
      class_position_percent: scp,
      exclude_from_total: !!item.excludeFromTotal,
    });
  }
  let id = String(exam?.id ?? ""),
    created = false,
    now = new Date().toISOString();
  const hasKey = (k: string) => Object.prototype.hasOwnProperty.call(exam || {}, k);
  let averages: any;
  if (hasKey("averages")) {
    try { averages = await cleanAverages(uid, exam, rows); }
    catch (e) { return { error: e instanceof Error ? e.message : "均分格式不正确", status: 400 }; }
  }
  let questionTypes: any;
  if (hasKey("question_type_scores")) {
    const input = exam.question_type_scores;
    if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).length > 40) return {error:"题型得分格式不正确",status:400};
    questionTypes = Object.create(null);
    try {
      const model = (globalThis as any).ScoreQuestionTypeModel;
      for (const [subject, types] of Object.entries(input)) {
        const row = rows.find((r) => r.subject === subject);
        if (!row) throw new Error(`题型「${subject}」须属于本次考试的科目`);
        const cleaned = model.clean(types, subject);
        const rawScore = row.raw_score ?? (row.raw_max_score === row.max_score ? row.actual_score : null);
        model.validate(cleaned, row.raw_max_score, rawScore);
        if (cleaned.length) questionTypes[subject] = cleaned;
      }
    } catch (e) { return {error: e instanceof Error ? e.message : "题型得分格式不正确",status:400}; }
  }
  const values: any = {
    name,
    exam_date: date,
    grade_level: category,
    total_rank: yr,
    total_participants: yn,
    total_class_rank: cr,
    total_class_participants: cn,
    total_year_position_percent: yp,
    total_class_position_percent: cp,
    total_actual_score: ta,
    total_raw_score: tr,
    is_hidden: !!exam?.is_hidden,
    updated_at: now,
  };
  /* 市/区排名与结束日期仅在本次请求显式携带时更新，避免旧客户端保存时被清空 */
  if (hasKey("city_rank")) values.city_rank = cityR;
  if (hasKey("city_participants")) values.city_participants = cityN;
  if (hasKey("district_rank")) values.district_rank = distR;
  if (hasKey("district_participants")) values.district_participants = distN;
  if (hasKey("end_date")) values.end_date = endDate;
  // Older clients omit this optional field; their saves must preserve existing references.
  if (hasKey("averages")) values.averages = averages;
  // Omission preserves data from older clients; an explicit {} clears it.
  if (hasKey("question_type_scores")) values.question_type_scores = questionTypes;
  let oldExam: any = null;
  if (id) {
    const owned = ownedExam!;
    if (owned.error) throw owned.error;
    if (!owned.data) return { error: "没有找到这次考试", status: 404 };
    oldExam = owned.data;
    // Legacy clients do not know cutoff fields. Never silently erase them on an ordinary edit.
    if (hasKey("averages") && exam.cutoff_scores_version !== 1) {
      for (const [key, old] of Object.entries(owned.data.averages || {}) as [string, any][]) {
        if (!old || (old.undergraduate == null && old.specialCutoff == null)) continue;
        const stillSelected = key === "total" || (key.startsWith("s:") && rows.some((r) => r.subject === key.slice(2))) || (key.startsWith("m:") && Array.isArray(exam.moduleIds) && exam.moduleIds.includes(key.slice(2)));
        if (!stillSelected) continue;
        if (averages[key] && averages[key].basis !== old.basis) return {error:"参考分数口径已变化，请使用最新版编辑分数线",status:400};
        const next = averages[key] || {basis:old.basis};
        for (const field of ["undergraduate","specialCutoff"]) if (next[field] == null && old[field] != null) next[field] = old[field];
        averages[key] = next;
      }
    }
    // Old clients replace means; preserve highest references with the original basis.
    if (hasKey("averages") && exam.reference_scores_version !== 1) {
      for (const [key, old] of Object.entries(owned.data.averages || {}) as [string, any][]) {
        if (!old || (old.classMax == null && old.yearMax == null)) continue;
        if (averages[key] && averages[key].basis !== old.basis) continue;
        const next = averages[key] || { basis: old.basis };
        for (const field of ["classMax","yearMax"]) if (next[field] == null && old[field] != null) next[field] = old[field];
        averages[key] = next;
      }
    }
  }
  if (hasKey("exam_goals") || oldExam?.exam_goals) {
    // Use authenticated ownership and existing database values for provenance;
    // clients cannot forge the original goal or set a recorded exam back to planned.
    const [previous, previousModules] = await Promise.all([
      oldExam ? db.from("score_tracker_scores").select("subject,actual_score,raw_score,rank_position,class_rank_position,year_position_percent,class_position_percent,target_score,max_score").eq("exam_id",id).eq("user_id",uid) : Promise.resolve({data:[],error:null}),
      oldExam ? db.from("score_tracker_exam_modules").select("module_id,ranks").eq("exam_id",id).eq("user_id",uid) : Promise.resolve({data:[],error:null}),
    ]);
    const checked = checkedModules;
    if (oldExam) {
      if (previous.error) throw previous.error;
      oldExam.scores = Object.fromEntries((previous.data||[]).map((x:any)=>[x.subject,{actual:x.actual_score,raw:x.raw_score,rank:x.rank_position,classRank:x.class_rank_position,yearPositionPercent:x.year_position_percent,classPositionPercent:x.class_position_percent,target:x.target_score,max:x.max_score}]));
      if (previousModules.error) throw previousModules.error;
      oldExam.moduleRanks=Object.fromEntries((previousModules.data||[]).map((x:any)=>[x.module_id,x.ranks||{}]));
    }
    if (checked.error) throw checked.error;
    const allowedIds = (checked.data||[]).map((x:any)=>String(x.id));
    const normalized = {...values,city_rank:hasKey("city_rank")?cityR:oldExam?.city_rank,district_rank:hasKey("district_rank")?distR:oldExam?.district_rank,moduleIds:allowedIds,moduleRanks:Object.fromEntries(Object.entries(exam.moduleRanks||{}).filter(([k])=>allowedIds.includes(k)).map(([k,v])=>[k,moduleRanksClean(v)])),scores:Object.fromEntries(rows.map((x:any)=>[x.subject,{target:x.target_score,max:x.max_score,actual:x.actual_score,raw:x.raw_score,rank:x.rank_position,classRank:x.class_rank_position,yearPositionPercent:x.year_position_percent,classPositionPercent:x.class_position_percent}]))};
    try {
      const supplied = hasKey("exam_goals") ? exam.exam_goals : oldExam.exam_goals;
      if (!supplied || typeof supplied !== "object" || Array.isArray(supplied) || !supplied.items || typeof supplied.items!=="object" || Array.isArray(supplied.items)) throw Error("考试目标格式不正确");
      const items: any = {};
      for (const [key,value] of Object.entries(supplied.items||{}) as [string,any][]) {
        if (!hasKey("exam_goals") && ((key.startsWith("s:")&&!normalized.scores[key.slice(2)])||(key.startsWith("m:")&&!normalized.moduleIds.includes(key.slice(2))))) continue;
        items[key]={...value};
      }
      // A planned score keeps its original full-mark basis; the legacy column
      // stores the equivalent score on the actual paper's scale.
      for (const row of rows) {
        const key="s:"+row.subject, g=items[key], prior=oldExam?.scores?.[row.subject];
        if (row.target_score!==null) {
          if(g && examGoals.num(g.score)!==null && examGoals.num(g.max)>0) {
            const projected=Math.round(Number(g.score)/Number(g.max)*row.max_score*100)/100;
            if(hasKey("exam_goals")) {
              if(Math.abs(projected-row.target_score)>0.011) throw Error(row.subject+"的目标分与满分不一致，请核对");
            } else if (Math.abs(projected-row.target_score)>0.011 || Number(prior?.target)!==Number(row.target_score)) {
              items[key]={...g,score:row.target_score,max:row.max_score};
            }
          } else items[key]={...g,score:row.target_score,max:row.max_score};
        } else if(g) { delete g.score; delete g.max; }
      }
      const meta=examGoals.evolve(oldExam,normalized,{items,planned:supplied.planned===true||oldExam?.exam_goals?.planned===true},now);
      values.exam_goals=meta;
      if (meta && new TextEncoder().encode(JSON.stringify(meta)).length > 60000) throw Error("考试目标记录过大");
      if(meta?.planned) values.is_hidden=true;
      else if(oldExam?.exam_goals?.planned&&examGoals.actual(normalized)) values.is_hidden=false;
    } catch(e) { return {error:e instanceof Error?e.message:"考试目标格式不正确",status:400}; }
  }
  if (id) {
    const r = await db.from("score_tracker_exams").update(values).eq("id", id).eq("user_id", uid);
    if (r.error) throw r.error;
  } else {
    const r = await db.from("score_tracker_exams").insert({ user_id: uid, ...values }).select("id").single();
    if (r.error) throw r.error;
    id = r.data.id;
    created = true;
  }
  const del = await db.from("score_tracker_scores").delete().eq("exam_id", id).eq("user_id", uid);
  if (del.error) throw del.error;
  if (rows.length) {
    const ins = await db.from("score_tracker_scores").insert(rows.map((r) => ({ ...r, exam_id: id, user_id: uid, updated_at: now })));
    if (ins.error) throw ins.error;
  }
  const md = await db.from("score_tracker_exam_modules").delete().eq("exam_id", id).eq("user_id", uid);
  if (md.error) throw md.error;
  if (rawModuleIds.length) {
    const owned = checkedModules;
    if (owned.error) throw owned.error;
    const valid = (owned.data ?? []).map((x: any) => x.id);
    if (valid.length) {
      // 组合排名：按 module_id 取出并清洗，随 exam_modules 一起保存
      const rawRanks: any = exam?.moduleRanks && typeof exam.moduleRanks === "object" ? exam.moduleRanks : {};
      const moduleRows2 = valid.map((module_id: string, i: number) => {
        const ranks = moduleRanksClean(rawRanks[module_id]);
        return { exam_id: id, user_id: uid, module_id, sort_order: i + 1, ranks: Object.keys(ranks).length ? ranks : null };
      });
      const mi = await db.from("score_tracker_exam_modules").insert(moduleRows2);
      if (mi.error) throw mi.error;
    }
  }
  return { ok: true, id, created, planned: values.exam_goals?.planned === true };
}

async function changePassword(uid: string, rawPw: unknown) {
  const pw = newPasswordOk(rawPw);
  if (!pw) return { error: "新密码请设置 6～20 位，可使用大小写字母、数字和符号", status: 400 };
  const now = new Date().toISOString();
  const r = await db
    .from("score_tracker_users")
    .update({ password_hash: await hashPasswordV2(pw), updated_at: now })
    .eq("id", uid);
  if (r.error) throw r.error;
  return { ok: true };
}
async function loginV2(body: any) {
  const username = text(body.username, 40);
  const pw = typeof body.password === "string" ? body.password : "";
  if (!username || !pw) return { error: "请输入用户名和密码", status: 400 };
  const cols = "id,username,original_username,is_admin,password_hash";
  let r = await db.from("score_tracker_users").select(cols).eq("username", username).maybeSingle();
  if (r.error) throw r.error;
  if (!r.data) {
    r = await db.from("score_tracker_users").select(cols).eq("original_username", username).maybeSingle();
    if (r.error) throw r.error;
  }
  const u = r.data;
  if (!u || typeof u.password_hash !== "string" || !u.password_hash.startsWith("v2$")) {
    return { error: "用户名或密码不正确", legacy: true, status: 401 };
  }
  if (!(await verifyPasswordV2(u.password_hash, pw))) return { error: "用户名或密码不正确", status: 401 };
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const token = btoa(String.fromCharCode(...raw)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const exp = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString();
  const ur = await db
    .from("score_tracker_users")
    .update({ session_token_hash: await sha(token), session_expires_at: exp })
    .eq("id", u.id);
  if (ur.error) throw ur.error;
  return { token, user: { id: u.id, username: u.username, is_admin: !!u.is_admin } };
}
async function getGoal(uid: string) {
  const r = await db
    .from("score_tracker_user_goals")
    .select("subject_goals,total_goal,target_rank,dream_school,exam_date,date_name,updated_at")
    .eq("user_id", uid)
    .maybeSingle();
  if (r.error) throw r.error;
  const g: any = r.data;
  if (!g) return { goal: null };
  return {
    goal: {
      subjects: g.subject_goals ?? {},
      totalGoal: g.total_goal === null || g.total_goal === undefined ? null : Number(g.total_goal),
      targetRank: g.target_rank == null ? null : Number(g.target_rank),
      school: g.dream_school ?? "",
      date: g.exam_date ?? "",
      dateName: g.date_name ?? "",
      updatedAt: g.updated_at,
    },
  };
}
async function saveGoal(uid: string, raw: any) {
  const subjects: Record<string, number> = {};
  if (raw?.subjects && typeof raw.subjects === "object" && !Array.isArray(raw.subjects)) {
    const keys = Object.keys(raw.subjects);
    if (keys.length > 30) return { error: "科目目标数量异常", status: 400 };
    for (const k of keys) {
      const name = text(k, 40),
        v = score(raw.subjects[k]);
      if (!name || v === null || v > 1000) continue;
      subjects[name] = v;
    }
  }
  const total = score(raw?.totalGoal);
  const rankPatch: Record<string, number | null> = {};
  if (Object.prototype.hasOwnProperty.call(raw || {}, "targetRank")) {
    const rank = raw.targetRank == null || raw.targetRank === "" ? null : Number(raw.targetRank);
    if (rank !== null && (!Number.isInteger(rank) || rank < 1 || rank > 10000000)) return { error: "目标名次请输入正整数", status: 400 };
    rankPatch.target_rank = rank;
  }
  const school = text(raw?.school, 40);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(raw?.date ?? "")) ? String(raw.date) : null;
  const dateName = text(raw?.dateName, 20);
  // Older clients omit targetRank. Preserve its stored value when editing scores.
  if (!("target_rank" in rankPatch)) {
    const existing = await db.from("score_tracker_user_goals").select("target_rank").eq("user_id", uid).maybeSingle();
    if (existing.error) throw existing.error;
    rankPatch.target_rank = existing.data?.target_rank ?? null;
  }
  const hasAny = Object.keys(subjects).length > 0 || total !== null || rankPatch.target_rank !== null || !!school || !!date;
  const now = new Date().toISOString();
  if (!hasAny) {
    const del = await db.from("score_tracker_user_goals").delete().eq("user_id", uid);
    if (del.error) throw del.error;
    return { ok: true, cleared: true };
  }
  const r = await db.from("score_tracker_user_goals").upsert(
    { user_id: uid, subject_goals: subjects, total_goal: total, ...rankPatch, dream_school: school, exam_date: date, date_name: dateName, updated_at: now },
    { onConflict: "user_id" }
  );
  if (r.error) throw r.error;
  return { ok: true };
}


async function featureVoteOverview(uid: string) {
  const r = await db.rpc("score_tracker_feature_vote_overview", { p_user_id: uid });
  if (r.error) throw r.error;
  return r.data ?? {
    submitted: false,
    availableCount: 0,
    totalVoters: 0,
    totalVotes: 0,
    options: [],
    myVotes: [],
    suggestions: [],
  };
}

async function submitFeatureVote(uid: string, rawIds: any, rawCustom: any) {
  const ids = Array.isArray(rawIds)
    ? [...new Set(rawIds.map((x: any) => String(x ?? "").trim()).filter(Boolean))].slice(0, 50)
    : [];
  const custom = String(rawCustom ?? "").trim();
  if (custom.length > 300) return { error: "新增需求不能超过 300 个字符", status: 400 };
  if (!ids.length && !custom) return { error: "请选择至少一项，或填写一个新增需求", status: 400 };

  let validIds: string[] = [];
  if (ids.length) {
    const or = await db
      .from("score_tracker_feature_vote_options")
      .select("id")
      .in("id", ids)
      .eq("is_active", true);
    if (or.error) throw or.error;
    validIds = (or.data ?? []).map((x: any) => String(x.id));
  }
  if (ids.length && !validIds.length && !custom) return { error: "所选功能已不可投票，请刷新后重试", status: 400 };

  let addedVotes = 0;
  if (validIds.length) {
    const er = await db
      .from("score_tracker_feature_votes")
      .select("option_id")
      .eq("user_id", uid)
      .in("option_id", validIds);
    if (er.error) throw er.error;
    const existing = new Set((er.data ?? []).map((x: any) => String(x.option_id)));
    const missing = validIds.filter((id) => !existing.has(id));
    if (missing.length) {
      const ir = await db.from("score_tracker_feature_votes").insert(
        missing.map((option_id) => ({ user_id: uid, option_id }))
      );
      if (ir.error && ir.error.code !== "23505") throw ir.error;
      addedVotes = missing.length;
    }
  }

  let suggestionId: string | null = null;
  if (custom) {
    const sr = await db
      .from("score_tracker_feature_vote_suggestions")
      .insert({ user_id: uid, content: custom })
      .select("id")
      .single();
    if (sr.error) throw sr.error;
    suggestionId = sr.data.id;
  }

  return { ok: true, addedVotes, suggestionId, overview: await featureVoteOverview(uid) };
}

async function refreshGrowth(uid:string){
  // Growth must never make saving a student's grades fail.
  try{await db.from('score_tracker_growth_accounts').update({last_refresh_at:null}).eq('user_id',uid);const r=await db.rpc('score_tracker_growth_refresh',{p_user:uid});if(r.error)console.error('growth_refresh_failed',r.error.code);}catch(_){console.error('growth_refresh_failed');}
}
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return out({ error: "Method not allowed" }, 405);
  try {
    const body = await req.json().catch(() => ({}));
    if(body.action==='achievement_release_status'){const r=await db.rpc('score_tracker_achievement_live_stats');const enabled=(Deno.env.get('SCORE_TRACKER_ACHIEVEMENTS_V2_ENABLED')??'true')==='true';const ready=!r.error&&r.data?.ready===true&&Number(r.data?.total)>0&&enabled;return out({achievement_release:2,ready,enabled},ready?200:503);}
    if(body.action==='release_capabilities'){const c=await aiReleaseCapabilities(db);return out(c,c.migration_ready?200:503);}
    if (String(body.action ?? "") === "login_v2") {
      const r = await loginV2(body);
      return r.error ? out({ error: r.error }, r.status ?? 401) : out(r);
    }
    const user = await auth(String(body.token ?? ""));
    if (!user) return out({ error: "登录已失效，请重新登录", code: "UNAUTHORIZED" }, 401);
    const action = String(body.action ?? "");
    if(['achievement_overview','achievement_refresh','achievement_ack','achievement_favorites','achievement_admin_grant'].includes(action)){
      try{return out(await achievements(db,user.id,body));}
      catch(e){console.error('achievement_service_failed', (e as any)?.code||'internal');return out({error:'成就服务暂不可用',code:'achievement_unavailable'},503);}
    }
    if(action==='account_status'){
      const r=await db.rpc('score_tracker_ai_account',{p_user:user.id});if(r.error)return out({error:'成长与AI额度服务暂不可用',code:'account_benefits_unavailable'},503);return out({account:r.data});
    }
    if(action==='account_usage'){
      const r=await db.from('score_tracker_ai_tasks').select('id,feature,status,charged_credits,created_at,finished_at').eq('user_id',user.id).order('created_at',{ascending:false}).limit(20);if(r.error)throw r.error;return out({usage:r.data||[]});
    }
    if (action === "reference_scores_capability") return out({ reference_scores_version: 1, cutoff_scores_version: 1 });
    if (action === "get_exam_reflection" || action === "save_exam_reflection") {
      const result = await examReflection(db, user.id, body);
      if(action==='save_exam_reflection'&&result.status<400){await refreshGrowth(user.id);}
      return out(result.data, result.status);
    }
    if (action === "save_participant_defaults") {
      try {
        return out({ participantDefaults: await saveParticipantDefaults(user.id, participantPatch(body.defaults)) });
      } catch (e) {
        return out({ error: e instanceof Error ? e.message : "默认人数保存失败" }, 400);
      }
    }
    if (action === "feature_vote_status" || action === "feature_vote_overview") return out(await featureVoteOverview(user.id));
    if (action === "feature_vote_submit") {
      const r = await submitFeatureVote(user.id, body.optionIds, body.customRequest);
      return r.error ? out({ error: r.error }, r.status ?? 400) : out(r);
    }
    if (action === "list_exams" || action === "bootstrap") return out(await list(user, body.exam_goal_version === 1));
    if (action === "save_classification") {
      const r = await saveClass(user.id, body.classification);
      return r.error ? out({ error: r.error }, r.status) : out(r);
    }
    if (action === "save_subjects") {
      try {
        const r = await saveSubjects(user.id, body.subjects);
        return r.error ? out({ error: r.error }, r.status) : out(r);
      } catch (e) {
        return out({ error: e instanceof Error ? e.message : "科目设置保存失败" }, 400);
      }
    }
    if (action === "save_exam") {
      let defaults;
      try { defaults = body.participantDefaults ? participantPatch(body.participantDefaults) : {}; }
      catch (e) { return out({ error: e instanceof Error ? e.message : "默认人数格式不正确" }, 400); }
      const r = await saveExam(user.id, body.exam ?? {});
      if(!r.error&&!r.planned&&body.quick_entry===true){const growth=await db.rpc('score_tracker_growth_observe',{p_user:user.id,p_event:'quick_entry_saved',p_metadata:{exam_id:r.id},p_at:new Date().toISOString()});if(growth.error)console.error('quick_growth_failed',growth.error.code);}
      if (r.error) return out({ error: r.error }, r.status);
      // A successful write must remain successful even if an optional read fails.
      const wantsSnapshot = body.return_exam_snapshot === 1 && body.exam_goal_version === 1;
      const growth = !r.planned ? refreshGrowth(user.id) : Promise.resolve();
      if (!wantsSnapshot) await growth;
      let response: any = r;
      let snapshotUser = user;
      if (r.created && Object.keys(defaults).length) {
        try {
          const participantDefaults = await saveParticipantDefaults(user.id, defaults, true);
          response = { ...r, participantDefaults };
          snapshotUser = { ...user, participant_defaults: participantDefaults };
        } catch (e) {
          console.error("participant_defaults_remember_failed", e);
          response = { ...r, participantDefaultsWarning: "考试已保存，默认人数暂未记住，可在科目设置中保存。" };
        }
      }
      // Opt-in only: existing clients retain the original response contract.
      if (wantsSnapshot && !response.participantDefaultsWarning) {
        try { response = { ...response, examSnapshot: await list(snapshotUser, true) }; }
        catch (_) { console.error("save_exam_snapshot_failed"); }
      }
      await growth;
      return out(response);
    }
    if (action === "change_password") {
      const r = await changePassword(user.id, body.newPassword);
      return r.error ? out({ error: r.error }, r.status) : out(r);
    }
    if (action === "get_goal") return out(await getGoal(user.id));
    if (action === "save_goal") {
      const r = await saveGoal(user.id, body.goal ?? {});
      if(!r.error){await refreshGrowth(user.id);}
      return r.error ? out({ error: r.error }, r.status) : out(r);
    }
    if (action === "toggle_exam_hidden") {
      const id = String(body.examId ?? "");
      if (!id) return out({ error: "缺少考试编号" }, 400);
      const r = await db
        .from("score_tracker_exams")
        .update({ is_hidden: !!body.hidden, updated_at: new Date().toISOString() })
        .eq("id", id)
        .eq("user_id", user.id)
        .select("id,is_hidden")
        .maybeSingle();
      if (r.error) throw r.error;
      if (!r.data) return out({ error: "没有找到这次考试" }, 404);

      return out({ ok: true, examId: id, is_hidden: !!r.data.is_hidden });
    }
    if (action === "delete_exam") {
      const id = String(body.examId ?? "");
      if (!id) return out({ error: "缺少考试编号" }, 400);
      const r = await db.from("score_tracker_exams").delete().eq("id", id).eq("user_id", user.id);
      if (r.error) throw r.error;

      return out({ ok: true });
    }
    return out({ error: "Unknown action" }, 400);
  } catch (e) {
    console.error(e);
    return out({ error: e instanceof Error ? e.message : "服务器暂时开小差了" }, 500);
  }
});
