"use strict";
/* Student Performance Dashboard — browser side.
   The Java server owns the data and the CIA/GPA maths (/api/state, /api/summary).
   This file edits a local copy of the state, saves it in the background, and
   patches only the parts of the page that changed so typing never loses focus. */

const ATTENDANCE_MIN = 75; // VTU minimum attendance (%)
const FINAL_SCORES = [100, 90, 80, 70, 60];

/* ---------- helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const isNum = (v) => v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v));
const toNum = (v) => (isNum(v) ? Number(v) : null);
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const fmt = (n, d = 0) => (n === null || n === undefined || !Number.isFinite(n) ? "—" : Number(n).toFixed(d));
const trim2 = (n) => (n === null || n === undefined ? "—" : String(Math.round(n * 100) / 100));
const uid = () =>
  crypto.randomUUID ? crypto.randomUUID() : "id-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const store = (k, v) => {
  try {
    if (v === undefined) return localStorage.getItem("spd." + k);
    localStorage.setItem("spd." + k, v);
  } catch (e) {
    return null;
  }
};

/* ---------- state ---------- */
let state = { periods: [], selectedPeriod: "", minGpa: 0, grades: [] };
let summaryData = null; // last summary from Java
const ui = {
  view: store("view") || "dashboard",
  exam: "all",
  setupTab: "subjects",
  newPeriod: false,
  syl: { branch: store("branch") || "CSE", semester: store("semester") || "3" },
  syllabus: null,
  live: null,
  focus: null,
  dirty: false,
  loaded: false,
};

const period = () => state.periods.find((p) => p.id === state.selectedPeriod) || null;
const findSubject = (id) => period()?.subjects.find((s) => s.id === id);
const findExam = (id) => period()?.exams.find((e) => e.id === id);
const findFormula = (id) => period()?.formulas.find((f) => f.id === id);
const included = (s, e) => !Array.isArray(s.examIds) || s.examIds.includes(e.id);
const markOf = (s, e) => toNum(s.marks?.[e.id]);
const examPct = (s, e) => {
  const m = markOf(s, e);
  return m === null ? null : (m / Number(e.maxMarks)) * 100;
};
function overall(s, p) {
  let earned = 0,
    possible = 0;
  for (const e of p.exams) {
    const m = included(s, e) ? markOf(s, e) : null;
    if (m !== null) {
      earned += m;
      possible += Number(e.maxMarks);
    }
  }
  return possible ? (earned / possible) * 100 : null;
}
function gradeFor(pct) {
  if (pct === null || pct === undefined) return null;
  let best = null;
  for (const g of state.grades)
    if (pct >= Number(g.minimumPercent) && (!best || Number(g.minimumPercent) > Number(best.minimumPercent))) best = g;
  return best;
}
const maxPoints = () => Math.max(0, ...state.grades.map((g) => Number(g.gradePoints) || 0));
const gradeTone = (g) => {
  if (!g) return "";
  const gp = Number(g.gradePoints);
  return gp <= 0 ? "bad" : gp >= maxPoints() * 0.8 ? "good" : "acc";
};
const gradeChip = (pct) => {
  const g = gradeFor(pct);
  return g ? `<span class="chip ${gradeTone(g)}" title="${fmt(Number(g.gradePoints), 0)} grade points">${esc(g.name)}</span>` : "";
};
const shortName = (s) => {
  if (s.courseCode && s.name.startsWith(s.courseCode)) return s.name.slice(s.courseCode.length).replace(/^\s*[—–-]\s*/, "") || s.name;
  return s.name;
};
const hasTarget = (s) => isNum(s.desiredScore);

function attInfo(s) {
  const a = s.attendance || {};
  const mode = a.mode === "percent" ? "percent" : "classes";
  let pct = null,
    attended = null,
    total = null;
  if (mode === "percent") pct = toNum(a.percent);
  else {
    total = toNum(a.total);
    attended = toNum(a.attended) ?? 0;
    if (total !== null && total > 0) pct = (attended / total) * 100;
  }
  const r = ATTENDANCE_MIN / 100;
  let note = "",
    tone = "";
  if (pct === null) note = mode === "classes" ? "Enter classes attended and held" : "Enter a percentage";
  else if (pct >= ATTENDANCE_MIN) {
    tone = "good";
    if (mode === "classes") {
      const can = Math.floor(attended / r - total + 1e-9);
      note = can > 0 ? `Can miss ${can} more ${can === 1 ? "class" : "classes"}` : "Right at the minimum — don’t miss the next class";
    } else note = "Meets the minimum";
  } else {
    tone = pct >= ATTENDANCE_MIN - 10 ? "warn" : "bad";
    if (mode === "classes") {
      const need = Math.ceil((r * total - attended) / (1 - r) - 1e-9);
      note = `Attend the next ${need} ${need === 1 ? "class" : "classes"} in a row to reach ${ATTENDANCE_MIN}%`;
    } else note = "Below the minimum";
  }
  return { mode, pct, attended, total, note, tone };
}

/* Mirrors the Java calculators so numbers update instantly while a save is pending. */
function localSummary() {
  const p = period();
  const out = {
    currentGpa: 0, desiredGpa: 0, markedSubjects: 0, targetSubjects: 0, credits: 0, maxCredits: 0, subjectCount: 0,
    attendanceAverage: 0, attendanceSet: false, minimumGpa: Number(state.minGpa) || 0, minimumSet: Number(state.minGpa) > 0, ciaResults: [],
  };
  if (!p) return out;
  const point = (pct) => Number(gradeFor(pct)?.gradePoints) || 0;
  let mc = 0, cp = 0, tc = 0, tp = 0;
  for (const s of p.subjects) {
    const c = Number(s.credits) || 0;
    out.credits += c;
    if (hasTarget(s)) { tp += point(Number(s.desiredScore)) * c; tc += c; out.targetSubjects++; }
    const o = overall(s, p);
    if (o !== null) { cp += point(o) * c; mc += c; out.markedSubjects++; }
  }
  out.currentGpa = mc ? cp / mc : 0;
  out.desiredGpa = tc ? tp / tc : 0;
  out.maxCredits = Number(p.maxCredits) || 0;
  out.subjectCount = p.subjects.length;
  const atts = p.subjects.map((s) => attInfo(s).pct).filter((v) => v !== null);
  out.attendanceSet = atts.length > 0;
  out.attendanceAverage = atts.length ? atts.reduce((a, b) => a + b, 0) / atts.length : 0;
  return out;
}
/* Prefer Java's numbers once they are in sync with the page. */
function summaryNow() {
  const s = localSummary();
  const b = summaryData;
  if (b && !ui.dirty && b._period === state.selectedPeriod) {
    for (const k of ["currentGpa", "desiredGpa", "credits", "maxCredits", "subjectCount", "attendanceAverage", "attendanceSet", "minimumGpa", "minimumSet"])
      if (b[k] !== undefined) s[k] = b[k];
  }
  s.ciaResults = b && b._period === state.selectedPeriod ? b.ciaResults || [] : [];
  return s;
}

/* ---------- API + saving ---------- */
async function api(path, opts) {
  const res = await fetch(path, opts);
  let body = null;
  try {
    body = await res.json();
  } catch (e) {
    /* no body */
  }
  if (res.status === 401 && !path.startsWith("/api/auth/")) {
    showAuth("login", "Your session ended. Please sign in again.");
    throw new Error("Please sign in.");
  }
  if (!res.ok) throw new Error(body?.error || `Request failed (${res.status})`);
  return body;
}

/* ---------- accounts ---------- */
let authMode = "login";
function showAuth(mode, message) {
  authMode = mode || "login";
  const register = authMode === "register";
  document.body.classList.add("signed-out");
  $("#auth").hidden = false;
  $("#auth-title").textContent = register ? "Create account" : "Sign in";
  $("#auth-submit").textContent = register ? "Create account" : "Sign in";
  $("#auth-switch").textContent = register ? "Already have an account? Sign in" : "New here? Create an account";
  $("#auth-pass").autocomplete = register ? "new-password" : "current-password";
  const msg = $("#auth-msg");
  msg.textContent = message || "";
  msg.hidden = !message;
  $("#auth-user").focus();
}
async function submitAuth(e) {
  e.preventDefault();
  const btn = $("#auth-submit");
  btn.disabled = true;
  try {
    await api("/api/auth/" + authMode, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: $("#auth-user").value, password: $("#auth-pass").value }),
    });
    location.reload(); // start fresh so nothing from a previous account is left on the page
  } catch (error) {
    const msg = $("#auth-msg");
    msg.textContent = error.message;
    msg.hidden = false;
    btn.disabled = false;
  }
}
async function signOut() {
  try {
    if (saveTimer) await flush();
    await api("/api/auth/logout", { method: "POST" });
  } finally {
    location.reload();
  }
}
async function refreshSummary() {
  const id = state.selectedPeriod;
  const data = await api("/api/summary" + (id ? "?periodId=" + encodeURIComponent(id) : ""));
  data._period = id;
  summaryData = data;
}
function normalize() {
  state.grades ||= [];
  state.periods ||= [];
  for (const p of state.periods) {
    p.exams ||= [];
    p.formulas ||= [];
    p.subjects ||= [];
    for (const f of p.formulas) f.components ||= [];
    for (const s of p.subjects) {
      s.marks ||= {};
      if (!Array.isArray(s.examIds)) s.examIds = p.exams.map((e) => e.id);
      s.attendance ||= { mode: "classes", attended: null, total: null, percent: null };
      s.formulaId ||= "";
    }
  }
}

let saveTimer = null,
  saveSeq = 0,
  inflight = Promise.resolve();
function setStatus(kind, text) {
  const el = $("#sync");
  el.dataset.s = kind;
  $("span", el).textContent = text || { saved: "All changes saved", saving: "Saving…", loading: "Connecting…", error: "Couldn’t save" }[kind];
  $("button", el).hidden = kind !== "error";
}
function markDirty() {
  ui.dirty = true;
  setStatus("saving");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 320);
}
function flush() {
  clearTimeout(saveTimer);
  saveTimer = null;
  const seq = ++saveSeq;
  const body = JSON.stringify(state);
  inflight = inflight.then(async () => {
    try {
      await api("/api/state", { method: "PUT", headers: { "Content-Type": "application/json" }, body });
      if (seq !== saveSeq) return; // a newer save is already queued
      await refreshSummary();
      if (seq !== saveSeq) return;
      ui.dirty = false;
      setStatus("saved");
      livePatch();
    } catch (error) {
      setStatus("error", "Couldn’t save");
      toast(error.message || "Could not save your changes.", { error: true });
    }
  });
  return inflight;
}
addEventListener("pagehide", () => {
  if (saveTimer) fetch("/api/state", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(state), keepalive: true });
});

/* ---------- toast ---------- */
let toastTimer;
function toast(text, { action, onAction, error = false, ms } = {}) {
  const el = $("#toast"),
    btn = $("button", el);
  $("span", el).textContent = text;
  el.classList.toggle("error", error);
  btn.hidden = !action;
  btn.textContent = action || "";
  btn.onclick = () => {
    el.classList.remove("visible");
    onAction?.();
  };
  el.classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("visible"), ms || (action ? 7000 : error ? 5000 : 2600));
}
/* Run a destructive change, then offer Undo instead of a confirm() popup. */
function destructive(text, fn) {
  const snap = JSON.stringify(state);
  fn();
  markDirty();
  render();
  toast(text, {
    action: "Undo",
    onAction: () => {
      state = JSON.parse(snap);
      summaryData = null;
      markDirty();
      render();
    },
  });
}

/* ---------- patching helpers ---------- */
function setHTML(el, html) {
  if (!el || el._h === html) return;
  const first = el._h === undefined;
  const old = {};
  if (!reduceMotion) $$("[data-k]", el).forEach((n) => (old[n.dataset.k] = n.style[n.dataset.p || "width"]));
  el._h = html;
  el.innerHTML = html;
  if (reduceMotion) return;
  const moved = [];
  $$("[data-k]", el).forEach((n) => {
    const prop = n.dataset.p || "width",
      target = n.style[prop],
      from = old[n.dataset.k] ?? (first ? "0%" : target);
    if (from !== target) moved.push([n, prop, target, from]);
  });
  moved.forEach(([n, prop, , from]) => (n.style[prop] = from));
  if (moved.length) {
    void el.offsetWidth;
    moved.forEach(([n, prop, target]) => (n.style[prop] = target));
  }
}
function tween(el, to, render) {
  const from = el._n ?? 0;
  el._n = to;
  cancelAnimationFrame(el._raf);
  if (reduceMotion || from === to) {
    el.textContent = render(to);
    return;
  }
  const t0 = performance.now();
  const step = (t) => {
    const k = Math.min(1, (t - t0) / 450);
    el.textContent = render(from + (to - from) * (1 - Math.pow(1 - k, 3)));
    if (k < 1) el._raf = requestAnimationFrame(step);
  };
  el._raf = requestAnimationFrame(step);
}

function renderPeriodPicker() {
  const sel = $("#period-select");
  const opts = state.periods.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("") || `<option value="">No periods yet</option>`;
  const sig = opts + "|" + state.selectedPeriod;
  if (sel.dataset.sig !== sig) {
    sel.innerHTML = opts;
    sel.value = state.selectedPeriod;
    sel.dataset.sig = sig;
  }
  sel.disabled = !state.periods.length;
}
function livePatch() {
  renderPeriodPicker();
  ui.live?.();
}

/* ---------- views: shared ---------- */
const needPeriod = (what) => `<div class="card"><p class="empty-hint">There’s no study period yet, so there’s nothing to ${what}. <button class="btn primary" data-act="goto" data-view="setup">Set one up</button></p></div>`;
function quickStartHTML() {
  const opt = (v, cur) => `<option value="${v}" ${String(cur) === String(v) ? "selected" : ""}>${v}</option>`;
  return `<div class="qs-grid">
    <section class="card"><h2>Start from the VTU 2025 course list</h2>
      <p>Pick a branch and semester. Every course arrives with its credits, ready for marks.</p>
      <div class="form-row">
        <label class="field">Branch<select data-role="branch">${["CSE", "ECE", "AIML"].map((b) => opt(b, ui.syl.branch)).join("")}</select></label>
        <label class="field">Semester<select data-role="semester">${["3", "4"].map((b) => `<option value="${b}" ${ui.syl.semester === b ? "selected" : ""}>Semester ${b}</option>`).join("")}</select></label>
        <button class="btn primary" data-act="qs-template">Create period</button>
      </div></section>
    <section class="card"><h2>Build your own</h2>
      <p>Name a year, semester or term, then add your subjects, exams and weights.</p>
      <div class="form-row">
        <label class="field grow">Period name<input type="text" data-role="pname" data-enter="create-period" placeholder="e.g. Year 1 – Semester 1"></label>
        <label class="field">Max credits<input type="number" min="0" step="0.5" class="num" data-role="pmax" data-enter="create-period" placeholder="Optional"></label>
        <button class="btn primary" data-act="create-period">Create period</button>
      </div></section></div>`;
}

/* ---------- dashboard ---------- */
function viewDashboard() {
  const p = period();
  if (!p)
    return `<header class="page-head"><div><h1>Welcome</h1><p class="sub">Set up your first study period to start tracking marks, GPA and attendance.</p></div></header>${quickStartHTML()}`;
  if (ui.exam !== "all" && !p.exams.some((e) => e.id === ui.exam)) ui.exam = "all";
  ui.live = liveDashboard;
  return `<header class="page-head"><div><h1>${esc(p.name)}</h1><p class="sub" id="dash-sub"></p></div>
    <div class="head-actions"><label class="inline">Scores for
      <select id="exam-select"><option value="all" ${ui.exam === "all" ? "selected" : ""}>All exams, overall</option>${p.exams.map((e) => `<option value="${esc(e.id)}" ${ui.exam === e.id ? "selected" : ""}>${esc(e.name)}</option>`).join("")}</select></label>
      <button class="btn primary" data-act="goto" data-view="marks">Enter marks</button></div></header>
    <section class="stats" id="stats"></section>
    <div class="dash-grid">
      <section class="card"><div class="card-head"><h2>Subject scores</h2><p id="chart-note"></p></div>
        <div class="score-rows" id="score-rows"></div>
        <div class="legend"><span><i class="good"></i>At or above target</span><span><i class="warn"></i>Below target</span><span><i></i>No target set</span><span><b></b>Target</span></div></section>
      <section class="card"><div class="card-head"><h2>What to work on</h2></div><ul class="advice" id="advice"></ul></section>
    </div>
    <section class="card" id="scenario-card" hidden>
      <div class="card-head"><div><h2>Predicted marks for upcoming exams</h2><p id="scenario-note"></p></div></div>
      <div class="scenario-grid" id="scenarios"></div></section>
    <div class="section-head"><h2>Subject progress</h2></div>
    <div class="progress-grid" id="progress"></div>`;
}

const STAT_DEFS = [["cur", "Current GPA"], ["des", "Desired GPA"], ["min", "Minimum GPA"], ["cred", "Credits"], ["att", "Attendance"]];
function setStat(id, { num, render, text, sub, tone = "", bar = null }) {
  const card = $("#stat-" + id);
  if (!card) return;
  const v = $("[data-v]", card);
  if (num !== undefined) {
    v.classList.remove("text");
    tween(v, num, render);
  } else {
    v._n = undefined;
    cancelAnimationFrame(v._raf);
    v.textContent = text;
    v.classList.add("text");
  }
  $("[data-s]", card).textContent = sub;
  card.dataset.tone = tone;
  const b = $(".bar", card);
  b.hidden = bar === null;
  if (bar !== null) {
    $("i", b).style.width = clamp(bar, 0, 100) + "%";
    b.className = "bar thin " + tone;
  }
}
function renderStats(s, p) {
  const box = $("#stats");
  if (!box.dataset.ready) {
    box.innerHTML = STAT_DEFS.map(([id, label]) => `<article class="stat" id="stat-${id}"><h3>${label}</h3><strong data-v>—</strong><p data-s></p><div class="bar thin" hidden><i></i></div></article>`).join("");
    box.dataset.ready = "1";
  }
  const n = s.subjectCount,
    d2 = (v) => fmt(v, 2);
  const haveCur = s.markedSubjects > 0,
    haveDes = s.targetSubjects > 0;
  haveCur
    ? setStat("cur", { num: s.currentGpa, render: d2, sub: `${s.markedSubjects} of ${n} subjects marked${s.markedSubjects < n ? " so far" : ""}` })
    : setStat("cur", { text: "—", sub: "No marks entered yet" });
  if (haveDes) {
    const gap = s.desiredGpa - s.currentGpa;
    setStat("des", { num: s.desiredGpa, render: d2, sub: haveCur ? (gap > 0.005 ? `${gap.toFixed(2)} above where you are now` : "You’re already at or above it") : `${s.targetSubjects} of ${n} subjects have a target` });
  } else setStat("des", { text: "—", sub: "Set targets in Setup" });
  if (s.minimumSet) {
    let sub = "Set by your grade scale", tone = "";
    if (haveCur) { const short = s.minimumGpa - s.currentGpa; tone = short > 0.005 ? "bad" : "good"; sub = short > 0.005 ? `Current GPA is ${short.toFixed(2)} short` : "Current GPA clears it"; }
    else if (haveDes && s.desiredGpa < s.minimumGpa) { tone = "warn"; sub = "Your targets fall short of it"; }
    setStat("min", { num: s.minimumGpa, render: d2, sub, tone });
  } else setStat("min", { text: "Not set", sub: "Add one in Grade scale" });
  const mx = s.maxCredits;
  if (mx > 0) {
    const tone = s.credits > mx ? "bad" : s.credits === mx ? "good" : "";
    setStat("cred", { num: s.credits, render: (v) => `${trim2(v)} / ${trim2(mx)}`, sub: s.credits > mx ? `${trim2(s.credits - mx)} over the limit` : s.credits === mx ? "Credit limit reached" : `${trim2(mx - s.credits)} credits left`, tone, bar: (s.credits / mx) * 100 });
  } else setStat("cred", { num: s.credits, render: trim2, sub: `${n} ${n === 1 ? "subject" : "subjects"}` });
  if (s.attendanceSet) {
    const low = p.subjects.filter((x) => { const a = attInfo(x); return a.pct !== null && a.pct < ATTENDANCE_MIN; }).length;
    setStat("att", { num: s.attendanceAverage, render: (v) => fmt(v, 1) + "%", sub: low ? `${low} ${low === 1 ? "subject" : "subjects"} below ${ATTENDANCE_MIN}%` : `All subjects at ${ATTENDANCE_MIN}% or more`, tone: low ? "warn" : s.attendanceAverage >= ATTENDANCE_MIN ? "good" : "bad", bar: s.attendanceAverage });
  } else setStat("att", { text: "—", sub: "Track it in Attendance" });
}

function scoreOf(s, p) {
  if (ui.exam === "all") return overall(s, p);
  const e = findExam(ui.exam);
  return e && included(s, e) ? examPct(s, e) : null;
}
function scoreRowsHTML(p) {
  const e = ui.exam === "all" ? null : findExam(ui.exam);
  const subs = p.subjects.filter((s) => !e || included(s, e));
  if (!subs.length) return `<p class="empty-hint">No subjects here yet. <button class="btn" data-act="goto" data-view="setup">Add subjects</button></p>`;
  return subs
    .map((s) => {
      const sc = scoreOf(s, p),
        t = toNum(s.desiredScore);
      const tone = sc === null || t === null ? "" : sc >= t ? "good" : "warn";
      return `<div class="srow ${sc === null ? "idle" : ""}"><span class="sname" title="${esc(s.name)}">${esc(shortName(s))}</span>
        <div class="bar ${tone}"><i data-k="sc-${esc(s.id)}" style="width:${sc === null ? 0 : clamp(sc, 0, 100)}%"></i>${t === null ? "" : `<b data-k="tg-${esc(s.id)}" data-p="left" style="left:${clamp(t, 0, 100)}%" title="Target ${fmt(t)}%"></b>`}</div>
        <span class="snum">${sc === null ? "—" : fmt(sc) + "%"}</span></div>`;
    })
    .join("");
}
function adviceHTML(p, s) {
  const items = [];
  const li = (tone, html) => items.push(`<li data-tone="${tone}"><div>${html}</div></li>`);
  const rows = p.subjects.map((x) => ({ x, sc: scoreOf(x, p), t: toNum(x.desiredScore) }));
  const e = ui.exam === "all" ? null : findExam(ui.exam);
  const behind = rows.filter((r) => r.sc !== null && r.t !== null && r.sc < r.t).sort((a, b) => b.t - b.sc - (a.t - a.sc));
  for (const r of behind) li("warn", `<b>${esc(shortName(r.x))}</b> <span>${fmt(r.sc)}% now, goal ${fmt(r.t)}% (${fmt(r.t - r.sc)} points to find)</span>`);
  const unmarked = rows.filter((r) => r.sc === null && r.t !== null && (!e || included(r.x, e)));
  if (unmarked.length) li("", `<b>No mark yet</b> <span>${unmarked.map((r) => esc(shortName(r.x))).join(", ")}</span>`);
  const lowAtt = p.subjects.filter((x) => { const a = attInfo(x); return a.pct !== null && a.pct < ATTENDANCE_MIN; });
  if (lowAtt.length) li("bad", `<b>Attendance below ${ATTENDANCE_MIN}%</b> <span>${lowAtt.map((x) => `${esc(shortName(x))} (${fmt(attInfo(x).pct)}%)`).join(", ")}</span>`);
  if (s.minimumSet && s.targetSubjects && s.desiredGpa < s.minimumGpa) li("bad", `<b>Targets fall short of the minimum GPA</b> <span>${s.desiredGpa.toFixed(2)} planned against ${s.minimumGpa.toFixed(2)} required</span>`);
  if (!p.exams.length) return `<li data-tone=""><div>Add an exam in Setup to compare marks with your goals.</div></li>`;
  if (!rows.some((r) => r.t !== null)) li("", `<span>Set a desired score for each subject in Setup to get suggestions.</span>`);
  if (!items.length || (!behind.length && !unmarked.length && !lowAtt.length && rows.some((r) => r.sc !== null))) li("good", `<b>On track</b> <span>You’re meeting or beating your targets${e ? " in " + esc(e.name) : ""}.</span>`);
  return items.join("");
}

function scenarioHTML(p, s) {
  const list = s.ciaResults.filter((r) => Array.isArray(r.scenarios) && r.scenarios.length);
  if (!list.length) return { html: "", note: "" };
  const f = list[0].scenarios[0];
  const note = `Marks you need in ${f.targetExamName} for each possible ${f.finalExamName} score. A cross means your target grade can’t be reached. Other unscored exams are assumed to match.`;
  const html = list
    .map((r) => {
      const sub = p.subjects.find((x) => x.id === r.subjectId);
      const o = sub ? overall(sub, p) : null;
      const sc0 = r.scenarios[0];
      const cols = FINAL_SCORES.map((pc) => {
        const sc = r.scenarios.find((x) => Number(x.finalPercent) === pc);
        const lab = `<span class="lab"><b>${pc}%</b>${esc(sc0.finalExamName)}</span>`;
        if (!sc) return `<div class="vcol"><span class="val">—</span><div class="vtrack"></div>${lab}</div>`;
        if (!sc.possible) return `<div class="vcol"><span class="val no" title="This final score can’t reach the target">×</span><div class="vtrack"></div>${lab}</div>`;
        const ratio = clamp((Number(sc.marksRequired) / Number(sc.targetExamMax)) * 100, 0, 100);
        return `<div class="vcol"><span class="val">${trim2(Number(sc.marksRequired))}<small>/${trim2(Number(sc.targetExamMax))}</small></span><div class="vtrack"><i data-k="vb-${esc(r.subjectId)}-${pc}" data-p="height" style="height:${ratio}%"></i></div>${lab}</div>`;
      }).join("");
      const now = o === null ? "No marks yet" : `Now ${fmt(o)}% ${gradeFor(o) ? "· " + esc(gradeFor(o).name) : ""}`;
      return `<article class="scenario"><h3>${esc(r.subjectName)}</h3><div class="facts"><span>${now}</span><span>Target ${esc(r.desiredGradeName || "—")} · ${fmt(Number(r.desiredGradePoint))} GP</span><span>${esc(sc0.targetExamName)} is out of ${trim2(Number(sc0.targetExamMax))}</span></div><div class="vbars">${cols}</div></article>`;
    })
    .join("");
  return { html, note };
}

function progressHTML(p, s) {
  if (!p.subjects.length) return `<p class="empty-hint">No subjects in this period yet. <button class="btn" data-act="goto" data-view="setup">Add subjects</button></p>`;
  return p.subjects
    .map((sub) => {
      const o = overall(sub, p),
        t = toNum(sub.desiredScore),
        cia = s.ciaResults.find((r) => r.subjectId === sub.id),
        a = attInfo(sub);
      const tone = o === null || t === null ? "" : o >= t ? "good" : "warn";
      const rows = [];
      rows.push(`<div><dt>Target</dt><dd>${t === null ? "Not set" : fmt(t) + "% " + (gradeFor(t) ? "· " + esc(gradeFor(t).name) : "")}</dd></div>`);
      if (cia) {
        if (cia.currentMark !== null && cia.currentMark !== undefined) rows.push(`<div><dt>${esc(cia.formulaName)}</dt><dd>${trim2(cia.currentMark)} / ${trim2(cia.finalMax)}</dd></div>`);
        else if (cia.currentPercent !== null && cia.currentPercent !== undefined) rows.push(`<div><dt>${esc(cia.formulaName)}</dt><dd>${fmt(cia.currentPercent, 1)}% so far</dd></div>`);
      }
      rows.push(`<div><dt>Attendance</dt><dd>${a.pct === null ? "Not tracked" : `<span class="chip ${a.tone}">${fmt(a.pct, 1)}%</span>`}</dd></div>`);
      let need = "";
      if (cia && cia.requiredPercent !== null && cia.requiredPercent !== undefined) {
        if (cia.requiredPercent <= 0) need = `<p class="need" data-tone="good">Your target is already secured — any score in the remaining exams works.</p>`;
        else if (!cia.possible) need = `<p class="need" data-tone="bad">Your target can’t be reached with the exams that are left.</p>`;
        else need = `<p class="need">Needs <b>${trim2(cia.requiredPercent)}%</b> in what’s left${(cia.predictions || []).length ? ": " + cia.predictions.map((x) => `${esc(x.examName)} <b>${trim2(x.marksRequired)}/${trim2(x.maxMarks)}</b>`).join(", ") : ""}.</p>`;
      }
      return `<article class="pcard"><div class="pcard-top"><div><h3>${esc(shortName(sub))}</h3><small>${sub.courseCode ? esc(sub.courseCode) + " · " : ""}${trim2(Number(sub.credits))} credits</small></div>
        <div class="pcard-score"><strong>${o === null ? "—" : fmt(o, 1) + "%"}</strong>${gradeChip(o)}</div></div>
        <div class="bar ${tone}"><i data-k="pc-${esc(sub.id)}" style="width:${o === null ? 0 : clamp(o, 0, 100)}%"></i>${t === null ? "" : `<b data-k="pt-${esc(sub.id)}" data-p="left" style="left:${clamp(t, 0, 100)}%"></b>`}</div>
        <dl>${rows.join("")}</dl>${need}</article>`;
    })
    .join("");
}

function liveDashboard() {
  const p = period();
  if (!p || !$("#stats")) return;
  const s = summaryNow();
  const e = ui.exam === "all" ? null : findExam(ui.exam);
  $("#dash-sub").textContent = `${p.subjects.length} ${p.subjects.length === 1 ? "subject" : "subjects"} · ${p.exams.length} ${p.exams.length === 1 ? "exam" : "exams"} · ${trim2(s.credits)} credits`;
  $("#chart-note").textContent = e ? `${e.name}, out of ${trim2(Number(e.maxMarks))}` : "Overall, across the marks entered";
  renderStats(s, p);
  setHTML($("#score-rows"), scoreRowsHTML(p));
  setHTML($("#advice"), adviceHTML(p, s));
  const sc = scenarioHTML(p, s);
  $("#scenario-card").hidden = !sc.html;
  $("#scenario-note").textContent = sc.note;
  setHTML($("#scenarios"), sc.html);
  setHTML($("#progress"), progressHTML(p, s));
}

/* ---------- marks ---------- */
function viewMarks() {
  const p = period();
  if (!p) return `<header class="page-head"><div><h1>Marks</h1></div></header>${needPeriod("enter marks for")}`;
  const head = `<header class="page-head"><div><h1>Marks</h1><p class="sub">${esc(p.name)} · changes save as you type. Press Enter to move down a column.</p></div></header>`;
  if (!p.subjects.length || !p.exams.length)
    return head + `<div class="card"><p class="empty-hint">Marks need at least one subject and one exam. <button class="btn primary" data-act="goto" data-view="setup">Open Setup</button></p></div>`;
  ui.live = liveMarks;
  const fmtDate = (d) => (d ? new Date(d + "T00:00:00").toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "");
  return `${head}<div class="card"><div class="tbl-wrap"><table class="grid"><thead><tr><th class="sticky">Subject</th>${p.exams
    .map((e) => `<th>${esc(e.name)}<small>out of ${trim2(Number(e.maxMarks))}${e.date ? " · " + fmtDate(e.date) : ""}</small></th>`)
    .join("")}<th>Overall</th></tr></thead><tbody>${p.subjects
    .map(
      (s) => `<tr><td class="sticky name-cell"><b>${esc(shortName(s))}</b><small>${s.courseCode ? esc(s.courseCode) + " · " : ""}${trim2(Number(s.credits))} cr</small></td>${p.exams
        .map((e) =>
          included(s, e)
            ? `<td><input class="mark-input" type="number" inputmode="decimal" min="0" max="${e.maxMarks}" step="any" placeholder="—" data-f="mark" data-id="${esc(s.id)}" data-exam="${esc(e.id)}" value="${markOf(s, e) ?? ""}" aria-label="${esc(shortName(s))}, ${esc(e.name)} marks"></td>`
            : `<td><span class="na" title="Not part of this exam">·</span></td>`,
        )
        .join("")}<td class="overall" data-overall="${esc(s.id)}"></td></tr>`,
    )
    .join("")}</tbody></table></div></div>`;
}
function liveMarks() {
  const p = period();
  if (!p) return;
  $$("[data-overall]").forEach((td) => {
    const s = findSubject(td.dataset.overall),
      o = s ? overall(s, p) : null;
    const html = o === null ? `<span class="muted">—</span>` : `<b>${fmt(o, 1)}%</b>${gradeChip(o)}`;
    if (td._h !== html) {
      td._h = html;
      td.innerHTML = html;
    }
  });
}

/* ---------- attendance ---------- */
function attRowHTML(s) {
  const a = attInfo(s),
    raw = s.attendance;
  const inputs =
    a.mode === "percent"
      ? `<div class="att-inputs"><input class="in num" type="number" min="0" max="100" step="any" placeholder="%" data-f="att.percent" data-id="${esc(s.id)}" value="${raw.percent ?? ""}" aria-label="Attendance percentage"> %</div>`
      : `<div class="att-inputs"><input class="in num" type="number" min="0" step="1" placeholder="0" data-f="att.attended" data-id="${esc(s.id)}" value="${raw.attended ?? ""}" aria-label="Classes attended"> of <input class="in num" type="number" min="0" step="1" placeholder="0" data-f="att.total" data-id="${esc(s.id)}" value="${raw.total ?? ""}" aria-label="Classes held"></div>`;
  const seg = (m, label) => `<button type="button" aria-pressed="${a.mode === m}" data-act="att-mode" data-id="${esc(s.id)}" data-mode="${m}">${label}</button>`;
  return `<tr data-att="${esc(s.id)}"><td class="name-cell"><b>${esc(shortName(s))}</b><small>${s.courseCode ? esc(s.courseCode) : ""}</small></td>
    <td><div class="seg">${seg("classes", "Classes")}${seg("percent", "Percent")}</div></td><td>${inputs}</td>
    <td class="att-bar"><span class="att-pct" data-a="pct"></span><div class="bar thin" data-a="bar"><i data-k="ab-${esc(s.id)}" style="width:0%"></i><b data-p="left" data-k="at-${esc(s.id)}" style="left:${ATTENDANCE_MIN}%"></b></div></td>
    <td class="att-status" data-a="note"></td></tr>`;
}
function viewAttendance() {
  const p = period();
  if (!p) return `<header class="page-head"><div><h1>Attendance</h1></div></header>${needPeriod("track attendance for")}`;
  const head = `<header class="page-head"><div><h1>Attendance</h1><p class="sub" id="att-sub"></p></div></header>`;
  if (!p.subjects.length) return head + `<div class="card"><p class="empty-hint">Add subjects first. <button class="btn primary" data-act="goto" data-view="setup">Open Setup</button></p></div>`;
  ui.live = liveAttendance;
  return `${head}<div class="card"><div class="tbl-wrap"><table class="grid"><thead><tr><th>Subject</th><th>Enter as</th><th>Attendance</th><th>Against the ${ATTENDANCE_MIN}% line</th><th>What it means</th></tr></thead><tbody>${p.subjects.map(attRowHTML).join("")}</tbody></table></div></div>`;
}
function liveAttendance() {
  const p = period();
  if (!p || !$("#att-sub")) return;
  const infos = p.subjects.map((s) => [s, attInfo(s)]);
  const known = infos.filter(([, a]) => a.pct !== null),
    low = known.filter(([, a]) => a.pct < ATTENDANCE_MIN).length;
  const avg = known.length ? known.reduce((t, [, a]) => t + a.pct, 0) / known.length : null;
  $("#att-sub").textContent = known.length ? `${p.name} · average ${fmt(avg, 1)}% · ${low ? low + (low === 1 ? " subject is" : " subjects are") + " below " + ATTENDANCE_MIN + "%" : "everything is at or above " + ATTENDANCE_MIN + "%"}` : `${p.name} · nothing tracked yet`;
  for (const [s, a] of infos) {
    const row = $(`[data-att="${CSS.escape(s.id)}"]`);
    if (!row) continue;
    $('[data-a="pct"]', row).textContent = a.pct === null ? "—" : fmt(a.pct, 1) + "%";
    const bar = $('[data-a="bar"]', row);
    bar.className = "bar thin " + a.tone;
    const fill = $("i", bar),
      w = a.pct === null ? "0%" : clamp(a.pct, 0, 100) + "%";
    if (fill.style.width !== w) fill.style.width = w;
    const note = $('[data-a="note"]', row);
    note.textContent = a.note;
    note.dataset.tone = a.tone;
  }
}

/* ---------- setup ---------- */
function viewSetup() {
  const p = period();
  ui.live = null;
  const head = `<header class="page-head"><div><h1>Setup</h1><p class="sub">Periods, subjects, exams and how your internal marks are weighted.</p></div></header>`;
  if (!p) return head + quickStartHTML();
  const chips = state.periods.map((x) => `<button class="chip ${x.id === p.id ? "on" : ""}" data-act="pick-period" data-id="${esc(x.id)}">${esc(x.name)}</button>`).join("");
  const newForm = ui.newPeriod
    ? `<div class="form-row sub-card" style="margin-top:0;border-top:0;padding-top:0;margin-bottom:16px"><label class="field grow">New period name<input type="text" data-role="pname" data-enter="create-period" placeholder="e.g. Year 2 – Semester 3"></label><label class="field">Max credits<input type="number" class="num" min="0" step="0.5" data-role="pmax" data-enter="create-period" placeholder="Optional"></label><button class="btn primary" data-act="create-period">Create</button><button class="btn quiet" data-act="toggle-new-period">Cancel</button></div>`
    : "";
  const periods = `<section class="card"><div class="card-head"><h2>Periods</h2><button class="btn" data-act="toggle-new-period">${ui.newPeriod ? "Close" : "New period"}</button></div>
    <div class="period-list">${chips}</div>${newForm}
    <div class="form-row"><label class="field grow">Name<input type="text" data-f="period.name" value="${esc(p.name)}"></label>
      <label class="field">Maximum credits<input class="num" type="number" min="0" step="0.5" data-f="period.max" value="${p.maxCredits || ""}" placeholder="Optional"></label>
      <button class="btn danger" data-act="rm-period">Remove this period</button></div></section>`;
  const tabs = [["subjects", "Subjects"], ["exams", "Exams"], ["formulas", "CIA formulas"], ["vtu", "VTU course list"]];
  const seg = `<div class="seg" role="tablist" style="margin:18px 0 0">${tabs.map(([k, l]) => `<button type="button" aria-pressed="${ui.setupTab === k}" data-act="setup-tab" data-tab="${k}">${l}</button>`).join("")}</div>`;
  const body = { subjects: setupSubjects, exams: setupExams, formulas: setupFormulas, vtu: setupVtu }[ui.setupTab](p);
  return head + periods + seg + body;
}
function setupSubjects(p) {
  const rows = p.subjects
    .map(
      (s) => `<tr><td><input class="in" data-f="subject.name" data-id="${esc(s.id)}" value="${esc(s.name)}" aria-label="Subject name">${s.courseCode ? `<small class="code">${esc(s.courseCode)}</small>` : ""}</td>
      <td><input class="in num" type="number" min="0.5" max="100" step="0.5" data-f="subject.credits" data-id="${esc(s.id)}" value="${s.credits}" aria-label="Credits"></td>
      <td><input class="in num" type="number" min="0" max="100" step="any" placeholder="—" data-f="subject.target" data-id="${esc(s.id)}" value="${s.desiredScore ?? ""}" aria-label="Target score"></td>
      <td><select data-f="subject.formula" data-id="${esc(s.id)}" aria-label="CIA formula"><option value="">No formula</option>${p.formulas.map((f) => `<option value="${esc(f.id)}" ${s.formulaId === f.id ? "selected" : ""}>${esc(f.name)}</option>`).join("")}</select></td>
      <td><div class="chips">${p.exams.length ? p.exams.map((e) => `<button type="button" class="chip" aria-pressed="${included(s, e)}" data-act="toggle-exam" data-id="${esc(s.id)}" data-exam="${esc(e.id)}">${esc(e.name)}</button>`).join("") : `<span class="muted">Add exams first</span>`}</div></td>
      <td class="end"><button class="btn quiet danger" data-act="rm-subject" data-id="${esc(s.id)}">Remove</button></td></tr>`,
    )
    .join("");
  return `<section class="card" style="margin-top:14px"><div class="card-head"><div><h2>Subjects</h2><p>Credits weight your GPA. The target is the percentage you’re aiming for.</p></div></div>
    <div class="tbl-wrap"><table class="grid"><thead><tr><th>Subject</th><th>Credits</th><th>Target %</th><th>CIA formula</th><th>Appears in</th><th></th></tr></thead><tbody>${rows}</tbody>
    <tfoot><tr><td><input class="in" id="new-subject-name" data-enter="add-subject" placeholder="New subject, e.g. Biology" aria-label="New subject name"></td>
      <td><input class="in num" id="new-subject-credits" type="number" min="0.5" step="0.5" data-enter="add-subject" placeholder="4" aria-label="Credits"></td>
      <td><input class="in num" id="new-subject-target" type="number" min="0" max="100" data-enter="add-subject" placeholder="—" aria-label="Target"></td>
      <td colspan="3"><button class="btn primary" data-act="add-subject">Add subject</button></td></tr></tfoot></table></div></section>`;
}
function setupExams(p) {
  const rows = p.exams
    .map(
      (e) => `<tr><td><input class="in" data-f="exam.name" data-id="${esc(e.id)}" value="${esc(e.name)}" aria-label="Exam name"></td>
      <td><input class="in num" type="number" min="1" step="any" data-f="exam.max" data-commit="change" data-id="${esc(e.id)}" value="${e.maxMarks}" aria-label="Maximum marks"></td>
      <td><input class="in" type="date" data-f="exam.date" data-id="${esc(e.id)}" value="${esc(e.date || "")}" aria-label="Exam date"></td>
      <td class="end"><button class="btn quiet danger" data-act="rm-exam" data-id="${esc(e.id)}">Remove</button></td></tr>`,
    )
    .join("");
  return `<section class="card" style="margin-top:14px"><div class="card-head"><div><h2>Exams</h2><p>Use your own names and maximums — IA 1, Quiz, Finals. Changing a maximum rescales marks you’ve already entered.</p></div></div>
    <div class="tbl-wrap"><table class="grid"><thead><tr><th>Exam</th><th>Maximum marks</th><th>Date</th><th></th></tr></thead><tbody>${rows}</tbody>
    <tfoot><tr><td><input class="in" id="new-exam-name" data-enter="add-exam" placeholder="New exam, e.g. IA 1" aria-label="New exam name"></td>
      <td><input class="in num" id="new-exam-max" type="number" min="1" step="any" data-enter="add-exam" placeholder="50" aria-label="Maximum marks"></td>
      <td><input class="in" id="new-exam-date" type="date" data-enter="add-exam" aria-label="Exam date"></td>
      <td class="end"><button class="btn primary" data-act="add-exam">Add exam</button></td></tr></tfoot></table></div></section>`;
}
function setupFormulas(p) {
  const cards = p.formulas
    .map(
      (f) => `<article class="formula"><div class="form-row"><label class="field grow">Formula name<input type="text" data-f="formula.name" data-id="${esc(f.id)}" value="${esc(f.name)}"></label>
      <label class="field">Final maximum<input class="num" type="number" min="1" step="any" data-f="formula.max" data-id="${esc(f.id)}" value="${f.finalMax}"></label>
      <button class="btn quiet danger" data-act="rm-formula" data-id="${esc(f.id)}">Remove</button></div>
      <div class="weights">${p.exams.map((e) => `<label class="field">${esc(e.name)} weight<input class="num" style="width:100%" type="number" min="0" step="any" placeholder="Leave out" data-f="formula.weight" data-id="${esc(f.id)}" data-exam="${esc(e.id)}" value="${f.components.find((c) => c.examId === e.id)?.weight ?? ""}"></label>`).join("")}</div></article>`,
    )
    .join("");
  return `<section class="card" style="margin-top:14px"><div class="card-head"><div><h2>Final CIA formulas</h2><p>A weighted mix of exams, scaled to a final maximum. Weights are relative — 30, 30, 40 works the same as 3, 3, 4.</p></div></div>
    ${cards || `<p class="empty-hint">No formulas yet. Add one below, then choose it per subject on the Subjects tab.</p>`}
    <article class="formula"><h3 style="margin-bottom:12px">New formula</h3><div class="form-row"><label class="field grow">Name<input type="text" id="new-formula-name" placeholder="e.g. CIA total"></label>
      <label class="field">Final maximum<input class="num" type="number" id="new-formula-max" min="1" step="any" placeholder="50"></label></div>
      <div class="weights">${p.exams.map((e) => `<label class="field">${esc(e.name)} weight<input class="num" style="width:100%" type="number" min="0" step="any" placeholder="e.g. 30" data-new-weight="${esc(e.id)}"></label>`).join("")}</div>
      <div style="margin-top:14px"><button class="btn primary" data-act="add-formula" ${p.exams.length ? "" : "disabled"}>Create formula</button>${p.exams.length ? "" : ` <span class="muted">Add exams first.</span>`}</div></article></section>`;
}
function setupVtu(p) {
  const sy = ui.syllabus;
  const sel = `<div class="form-row"><label class="field">Branch<select data-role="branch" id="syl-branch">${["CSE", "ECE", "AIML"].map((b) => `<option ${ui.syl.branch === b ? "selected" : ""}>${b}</option>`).join("")}</select></label>
    <label class="field">Semester<select data-role="semester" id="syl-sem">${["3", "4"].map((b) => `<option value="${b}" ${ui.syl.semester === b ? "selected" : ""}>Semester ${b}</option>`).join("")}</select></label></div>`;
  let list = `<p class="empty-hint" style="margin-top:14px">Loading courses…</p>`;
  if (sy && sy.error) list = `<p class="empty-hint" style="margin-top:14px">${esc(sy.error)}</p>`;
  else if (sy && sy.courses) {
    const have = (c) => p.subjects.some((s) => s.courseCode === c.code);
    const left = sy.courses.filter((c) => !have(c)).length;
    list = `<p class="note" style="margin-top:14px">VTU ${esc(sy.scheme)} · checked ${esc(sy.checkedOn)} · <a href="${esc(sy.sourceUrl)}" target="_blank" rel="noopener noreferrer" style="color:var(--accent)">official source</a></p>
      <div class="form-row" style="margin-top:12px"><button class="btn primary" data-act="syl-add-all" ${left ? "" : "disabled"}>${left ? `Add ${left === sy.courses.length ? "all " : "remaining "}${left} to this period` : "All courses added"}</button><button class="btn" data-act="syl-new-period">Create a new period from this list</button></div>
      <div class="course-list">${sy.courses.map((c, i) => `<div class="course"><code>${esc(c.code)}</code><span>${esc(c.name)}</span><span class="cr">${trim2(Number(c.credits))} credits</span>${have(c) ? `<span class="chip good">Added</span>` : `<button class="btn" data-act="syl-add" data-i="${i}">Add</button>`}</div>`).join("")}</div>`;
  }
  if (!sy) loadSyllabus();
  return `<section class="card" style="margin-top:14px"><div class="card-head"><div><h2>VTU 2025 course list</h2><p>Pick a branch and semester, then add courses with their official credits.</p></div></div>${sel}${list}</section>`;
}
async function loadSyllabus() {
  const key = ui.syl.branch + ui.syl.semester;
  try {
    const r = await api(`/api/syllabus?branch=${encodeURIComponent(ui.syl.branch)}&semester=${encodeURIComponent(ui.syl.semester)}`);
    if (key !== ui.syl.branch + ui.syl.semester) return;
    ui.syllabus = r;
  } catch (e) {
    ui.syllabus = { error: e.message || "Could not load the VTU course list." };
  }
  if (ui.view === "setup" && ui.setupTab === "vtu") render();
}
function courseToSubject(c, p) {
  return { id: uid(), name: `${c.code} — ${c.name}`, courseCode: c.code, syllabusScheme: "VTU 2025", credits: Number(c.credits), desiredScore: null, examIds: p.exams.map((e) => e.id), marks: {}, attendance: { mode: "classes", attended: null, total: null, percent: null }, formulaId: "" };
}
function makePeriod(name, maxCredits = 0) {
  const p = { id: uid(), name, maxCredits, subjects: [], exams: [], formulas: [] };
  state.periods.push(p);
  state.selectedPeriod = p.id;
  summaryData = null;
  return p;
}
async function templateFor(branch, semester) {
  ui.syl = { branch, semester };
  store("branch", branch);
  store("semester", semester);
  return api(`/api/syllabus?branch=${encodeURIComponent(branch)}&semester=${encodeURIComponent(semester)}`);
}

/* ---------- grade scale ---------- */
function stripHTML() {
  const g = [...state.grades].sort((a, b) => a.minimumPercent - b.minimumPercent);
  return g.map((x, i) => `<div class="gseg" style="flex:${Math.max(0.0001, (g[i + 1] ? g[i + 1].minimumPercent : 100) - x.minimumPercent)} 1 0;opacity:${0.45 + 0.55 * (maxPoints() ? Number(x.gradePoints) / maxPoints() : 1)}" title="${esc(x.name)}: from ${x.minimumPercent}%">${esc(x.name)}</div>`).join("");
}
function viewGrades() {
  state.grades.sort((a, b) => b.minimumPercent - a.minimumPercent);
  ui.live = () => {
    const el = $("#gstrip");
    if (el) setHTML(el, stripHTML());
  };
  return `<header class="page-head"><div><h1>Grade scale</h1><p class="sub">The cut-offs and grade points your GPA is worked out from.</p></div></header>
    <section class="card"><div class="card-head"><h2>Score bands</h2></div><div class="gstrip" id="gstrip"></div><div class="gaxis"><span>0%</span><span>50%</span><span>100%</span></div>
      <div class="form-row" style="margin-bottom:8px"><label class="field">Minimum required GPA <input class="num" type="number" min="0" max="${maxPoints()}" step="0.01" data-f="min-gpa" value="${state.minGpa || ""}" placeholder="Optional"></label><span class="note" style="padding-bottom:8px">Leave blank or 0 if your school has no minimum.</span></div>
      <div class="tbl-wrap"><table class="grid"><thead><tr><th>Grade</th><th>Minimum score %</th><th>Grade points</th><th></th></tr></thead><tbody>${state.grades
        .map((g, i) => `<tr><td><input class="in num" data-f="grade.name" data-i="${i}" value="${esc(g.name)}" aria-label="Grade name"></td><td><input class="in num" type="number" min="0" max="100" step="any" data-f="grade.min" data-i="${i}" value="${g.minimumPercent}" aria-label="Minimum percent"></td><td><input class="in num" type="number" min="0" step="any" data-f="grade.points" data-i="${i}" value="${g.gradePoints}" aria-label="Grade points"></td><td class="end"><button class="btn quiet danger" data-act="rm-grade" data-i="${i}">Remove</button></td></tr>`)
        .join("")}</tbody>
      <tfoot><tr><td><input class="in num" id="new-grade-name" data-enter="add-grade" placeholder="A" aria-label="Grade name"></td><td><input class="in num" id="new-grade-min" type="number" min="0" max="100" step="any" data-enter="add-grade" placeholder="70" aria-label="Minimum percent"></td><td><input class="in num" id="new-grade-points" type="number" min="0" step="any" data-enter="add-grade" placeholder="8" aria-label="Grade points"></td><td class="end"><button class="btn primary" data-act="add-grade">Add grade</button></td></tr></tfoot></table></div></section>`;
}

/* ---------- render + navigation ---------- */
const VIEWS = { dashboard: viewDashboard, marks: viewMarks, attendance: viewAttendance, setup: viewSetup, grades: viewGrades };
function render({ enter = false } = {}) {
  if (!VIEWS[ui.view]) ui.view = "dashboard";
  const main = $("#view"),
    y = scrollY;
  $$("#nav button").forEach((b) => b.classList.toggle("active", b.dataset.view === ui.view));
  ui.live = null;
  main.innerHTML = VIEWS[ui.view]();
  if (enter) {
    main.classList.remove("enter");
    void main.offsetWidth;
    main.classList.add("enter");
  }
  renderPeriodPicker();
  ui.live?.();
  if (ui.focus) {
    const el = $(ui.focus);
    ui.focus = null;
    el?.focus();
  } else if (!enter) scrollTo(0, y);
}
function go(view) {
  ui.view = view;
  store("view", view);
  scrollTo(0, 0);
  render({ enter: true });
}

/* ---------- editing ---------- */
const ok = () => ({ ok: true });
const bad = (msg, soft = false) => ({ ok: false, msg, soft });
function applyField(t) {
  const f = t.dataset.f,
    v = t.value,
    p = period(),
    id = t.dataset.id;
  const n = v === "" ? null : Number(v);
  switch (f) {
    case "period.name": if (!v.trim()) return bad("Give the period a name.", true); p.name = v.trim(); return ok();
    case "period.max": if (n !== null && !(n >= 0 && n <= 1000)) return bad("Maximum credits must be 0 or more."); p.maxCredits = n || 0; return ok();
    case "subject.name": { if (!v.trim()) return bad("A subject needs a name.", true); findSubject(id).name = v.trim(); return ok(); }
    case "subject.credits": if (n === null || !(n > 0 && n <= 100)) return bad("Credits must be between 0.5 and 100.", n === null); findSubject(id).credits = n; return ok();
    case "subject.target": if (n !== null && !(n >= 0 && n <= 100)) return bad("A target is a percentage from 0 to 100."); findSubject(id).desiredScore = n; return ok();
    case "subject.formula": findSubject(id).formulaId = v; return ok();
    case "exam.name": if (!v.trim()) return bad("An exam needs a name.", true); findExam(id).name = v.trim(); return ok();
    case "exam.date": findExam(id).date = v; return ok();
    case "exam.max": {
      const e = findExam(id);
      if (n === null || !(n > 0 && n <= 100000)) return bad("Maximum marks must be greater than zero.");
      const old = Number(e.maxMarks);
      if (old !== n) {
        const had = p.subjects.some((s) => markOf(s, e) !== null);
        p.subjects.forEach((s) => { const m = markOf(s, e); if (m !== null) s.marks[e.id] = Math.round((m / old) * n * 100) / 100; });
        e.maxMarks = n;
        if (had) toast("Marks you’d entered were rescaled to the new maximum.");
      }
      return ok();
    }
    case "mark": {
      const s = findSubject(id),
        e = findExam(t.dataset.exam);
      if (n === null) { delete s.marks[e.id]; return ok(); }
      if (!(n >= 0 && n <= Number(e.maxMarks))) return bad(`Marks must be between 0 and ${trim2(Number(e.maxMarks))}.`);
      s.marks[e.id] = n;
      return ok();
    }
    case "att.attended":
    case "att.total":
    case "att.percent": {
      const a = findSubject(id).attendance,
        key = f.slice(4);
      if (n !== null && !(n >= 0)) return bad("Enter zero or more.");
      if (key === "percent") { if (n !== null && n > 100) return bad("Attendance can’t be more than 100%."); a.percent = n; return ok(); }
      if (n !== null && n !== Math.floor(n)) return bad("Classes are whole numbers.");
      const att = key === "attended" ? n : toNum(a.attended),
        tot = key === "total" ? n : toNum(a.total);
      if (att !== null && tot !== null && att > tot) return bad("Attended classes can’t exceed classes held.", true);
      a[key] = n;
      return ok();
    }
    case "formula.name": if (!v.trim()) return bad("Give the formula a name.", true); findFormula(id).name = v.trim(); return ok();
    case "formula.max": if (n === null || !(n > 0)) return bad("The final maximum must be greater than zero.", n === null); findFormula(id).finalMax = n; return ok();
    case "formula.weight": {
      const fm = findFormula(id);
      if (n !== null && !(n >= 0 && n <= 10000)) return bad("Weights are positive numbers.");
      const next = fm.components.filter((c) => c.examId !== t.dataset.exam);
      if (n > 0) next.push({ examId: t.dataset.exam, weight: n });
      if (!next.length) return bad("A formula needs at least one exam weight.", true);
      fm.components = next.sort((a, b) => p.exams.findIndex((e) => e.id === a.examId) - p.exams.findIndex((e) => e.id === b.examId));
      return ok();
    }
    case "grade.name": if (!v.trim()) return bad("A grade needs a name.", true); state.grades[+t.dataset.i].name = v.trim(); return ok();
    case "grade.min": if (n === null || !(n >= 0 && n <= 100)) return bad("Cut-offs are percentages from 0 to 100.", n === null); state.grades[+t.dataset.i].minimumPercent = n; return ok();
    case "grade.points": if (n === null || !(n >= 0 && n <= 100)) return bad("Grade points must be zero or more.", n === null); state.grades[+t.dataset.i].gradePoints = n; return ok();
    case "min-gpa": if (n !== null && !(n >= 0 && n <= maxPoints())) return bad(`The minimum GPA must fit your scale (0 to ${maxPoints()}).`); state.minGpa = n || 0; return ok();
  }
  return ok();
}
function currentValue(t) {
  const f = t.dataset.f, id = t.dataset.id, p = period();
  switch (f) {
    case "period.name": return p.name;
    case "period.max": return p.maxCredits || "";
    case "subject.name": return findSubject(id).name;
    case "subject.credits": return findSubject(id).credits;
    case "subject.target": return findSubject(id).desiredScore ?? "";
    case "exam.name": return findExam(id).name;
    case "exam.max": return findExam(id).maxMarks;
    case "mark": return findSubject(id).marks[t.dataset.exam] ?? "";
    case "att.attended": case "att.total": case "att.percent": return findSubject(id).attendance[f.slice(4)] ?? "";
    case "formula.name": return findFormula(id).name;
    case "formula.max": return findFormula(id).finalMax;
    case "formula.weight": return findFormula(id).components.find((c) => c.examId === t.dataset.exam)?.weight ?? "";
    case "grade.name": return state.grades[+t.dataset.i].name;
    case "grade.min": return state.grades[+t.dataset.i].minimumPercent;
    case "grade.points": return state.grades[+t.dataset.i].gradePoints;
    case "min-gpa": return state.minGpa || "";
  }
  return t.value;
}
function onInput(e) {
  const t = e.target;
  if (!t.dataset.f || t.tagName === "SELECT" || t.dataset.commit === "change") return;
  const r = applyField(t);
  t.classList.toggle("invalid", !r.ok && !r.soft);
  if (r.ok) {
    markDirty();
    livePatch();
  }
}
function onChange(e) {
  const t = e.target;
  if (t.id === "period-select") { switchPeriod(t.value); return; }
  if (t.id === "exam-select") { ui.exam = t.value; render(); return; }
  if (t.dataset.role === "branch" || t.dataset.role === "semester") {
    ui.syl[t.dataset.role] = t.value;
    store(t.dataset.role, t.value);
    if (t.closest("#view") && ui.view === "setup") { ui.syllabus = null; render(); }
    return;
  }
  if (!t.dataset.f) return;
  const r = applyField(t);
  if (r.ok) {
    t.classList.remove("invalid");
    markDirty();
    livePatch();
  } else {
    t.value = currentValue(t);
    t.classList.remove("invalid");
    toast(r.msg, { error: true });
  }
}
function switchPeriod(id) {
  state.selectedPeriod = id;
  summaryData = null;
  ui.exam = "all";
  markDirty();
  flush();
  render();
}

/* ---------- clicks ---------- */
const val = (sel, root = document) => $(sel, root)?.value ?? "";
function onClick(e) {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const p = period(),
    a = b.dataset.act,
    id = b.dataset.id;
  const card = b.closest(".card");
  switch (a) {
    case "goto": return go(b.dataset.view);
    case "retry-save": return flush();
    case "setup-tab": ui.setupTab = b.dataset.tab; return render();
    case "toggle-new-period": ui.newPeriod = !ui.newPeriod; ui.focus = "[data-role=pname]"; return render();
    case "pick-period": return switchPeriod(id);
    case "create-period": {
      const name = val("[data-role=pname]", card).trim();
      if (!name) { $("[data-role=pname]", card)?.classList.add("invalid"); return toast("Name your year or semester first.", { error: true }); }
      makePeriod(name, Number(val("[data-role=pmax]", card)) || 0);
      ui.newPeriod = false;
      ui.view = "setup"; ui.setupTab = "subjects"; ui.focus = "#new-subject-name";
      markDirty(); flush(); return render({ enter: true });
    }
    case "qs-template": return fromTemplate(val("[data-role=branch]", card), val("[data-role=semester]", card));
    case "syl-new-period": return ui.syllabus && fromTemplate(ui.syl.branch, ui.syl.semester);
    case "syl-add-all": {
      let n = 0;
      (ui.syllabus?.courses || []).forEach((c) => { if (!p.subjects.some((s) => s.courseCode === c.code)) { p.subjects.push(courseToSubject(c, p)); n++; } });
      markDirty(); render(); return toast(n ? `Added ${n} ${n === 1 ? "course" : "courses"}.` : "Those courses are already here.");
    }
    case "syl-add": {
      const c = ui.syllabus?.courses?.[+b.dataset.i];
      if (c && !p.subjects.some((s) => s.courseCode === c.code)) { p.subjects.push(courseToSubject(c, p)); markDirty(); render(); }
      return;
    }
    case "rm-period": return destructive(`Removed “${p.name}”.`, () => { state.periods = state.periods.filter((x) => x.id !== p.id); state.selectedPeriod = state.periods[0]?.id || ""; summaryData = null; });
    case "rm-subject": { const s = findSubject(id); return destructive(`Removed ${shortName(s)}.`, () => (p.subjects = p.subjects.filter((x) => x.id !== id))); }
    case "rm-exam": {
      const ex = findExam(id);
      return destructive(`Removed ${ex.name} and its marks.`, () => {
        p.exams = p.exams.filter((x) => x.id !== id);
        p.subjects.forEach((s) => { delete s.marks[id]; s.examIds = s.examIds.filter((x) => x !== id); });
        // Java rejects formulas that point at a missing exam, so tidy them here.
        p.formulas.forEach((f) => (f.components = f.components.filter((c) => c.examId !== id)));
        const dead = p.formulas.filter((f) => !f.components.length).map((f) => f.id);
        p.formulas = p.formulas.filter((f) => f.components.length);
        p.subjects.forEach((s) => { if (dead.includes(s.formulaId)) s.formulaId = ""; });
        if (ui.exam === id) ui.exam = "all";
      });
    }
    case "rm-formula": return destructive(`Removed ${findFormula(id).name}.`, () => { p.formulas = p.formulas.filter((f) => f.id !== id); p.subjects.forEach((s) => { if (s.formulaId === id) s.formulaId = ""; }); });
    case "rm-grade": if (state.grades.length <= 1) return toast("Keep at least one grade rule.", { error: true }); return destructive("Removed that grade.", () => state.grades.splice(+b.dataset.i, 1));
    case "toggle-exam": {
      const s = findSubject(id), ex = b.dataset.exam;
      if (s.examIds.includes(ex)) {
        const has = s.marks[ex] !== undefined;
        const apply = () => { s.examIds = s.examIds.filter((x) => x !== ex); delete s.marks[ex]; };
        return has ? destructive(`${shortName(s)} no longer takes ${findExam(ex).name}; its mark was cleared.`, apply) : (apply(), markDirty(), render());
      }
      s.examIds.push(ex); markDirty(); return render();
    }
    case "att-mode": { const s = findSubject(id); s.attendance.mode = b.dataset.mode; markDirty(); return render(); }
    case "add-subject": {
      const name = val("#new-subject-name").trim(), credits = Number(val("#new-subject-credits")), t = val("#new-subject-target");
      if (!name || !(credits > 0)) return toast("Enter a subject name and its credits.", { error: true });
      if (t !== "" && !(Number(t) >= 0 && Number(t) <= 100)) return toast("A target is a percentage from 0 to 100.", { error: true });
      p.subjects.push({ ...courseToSubject({ code: "", name, credits }, p), name, courseCode: undefined, syllabusScheme: undefined, desiredScore: t === "" ? null : Number(t) });
      ui.focus = "#new-subject-name"; markDirty(); return render();
    }
    case "add-exam": {
      const name = val("#new-exam-name").trim(), max = Number(val("#new-exam-max"));
      if (!name || !(max > 0)) return toast("Enter an exam name and its maximum marks.", { error: true });
      const ex = { id: uid(), name, maxMarks: max, date: val("#new-exam-date") };
      p.exams.push(ex); p.subjects.forEach((s) => s.examIds.push(ex.id));
      ui.focus = "#new-exam-name"; markDirty(); return render();
    }
    case "add-formula": {
      const name = val("#new-formula-name").trim(), max = Number(val("#new-formula-max"));
      const components = $$("[data-new-weight]").map((i) => ({ examId: i.dataset.newWeight, weight: Number(i.value) || 0 })).filter((c) => c.weight > 0);
      if (!name || !(max > 0) || !components.length) return toast("Enter a name, a final maximum and at least one exam weight.", { error: true });
      p.formulas.push({ id: uid(), name, finalMax: max, components }); markDirty(); return render();
    }
    case "add-grade": {
      const name = val("#new-grade-name").trim(), min = val("#new-grade-min"), pts = val("#new-grade-points");
      if (!name || min === "" || pts === "") return toast("Fill in the grade, its cut-off and its points.", { error: true });
      if (!(Number(min) >= 0 && Number(min) <= 100)) return toast("Cut-offs are percentages from 0 to 100.", { error: true });
      state.grades.push({ name, minimumPercent: Number(min), gradePoints: Number(pts) });
      ui.focus = "#new-grade-name"; markDirty(); return render();
    }
  }
}
async function fromTemplate(branch, semester) {
  try {
    const t = await templateFor(branch, semester);
    const p = makePeriod(`${t.branch} Semester ${t.semester}`);
    t.courses.forEach((c) => p.subjects.push(courseToSubject(c, p)));
    ui.syllabus = t;
    ui.view = "setup"; ui.setupTab = "subjects";
    markDirty(); flush(); render({ enter: true });
    toast(`Created ${p.name} with ${p.subjects.length} courses.`);
  } catch (error) {
    toast(error.message, { error: true });
  }
}
function onKey(e) {
  const t = e.target;
  if (e.key === "Enter" && t.dataset?.enter) { e.preventDefault(); $(`[data-act="${t.dataset.enter}"]`, t.closest(".card") || document)?.click(); return; }
  if (e.key === "Enter" && t.classList?.contains("mark-input")) {
    e.preventDefault();
    const col = $$(`.mark-input[data-exam="${CSS.escape(t.dataset.exam)}"]`),
      next = col[col.indexOf(t) + 1];
    if (next) { next.focus(); next.select(); }
  }
}

/* ---------- start ---------- */
async function start() {
  document.addEventListener("input", onInput);
  document.addEventListener("change", onChange);
  document.addEventListener("click", onClick);
  document.addEventListener("keydown", onKey);
  $("#nav").addEventListener("click", (e) => { const b = e.target.closest("[data-view]"); if (b) go(b.dataset.view); });
  $("#auth-form").addEventListener("submit", submitAuth);
  $("#auth-switch").addEventListener("click", () => showAuth(authMode === "login" ? "register" : "login"));
  $("#logout").addEventListener("click", signOut);
  try {
    const me = await api("/api/auth/me");
    if (!me.user) {
      showAuth("login");
      setStatus("loading", "Signed out");
      return;
    }
    $("#account-name").textContent = me.user;
    $("#account").hidden = false;
    state = await api("/api/state");
    normalize();
    await refreshSummary();
    ui.loaded = true;
    setStatus("saved");
    render({ enter: true });
  } catch (error) {
    setStatus("error", "Offline");
    $("#sync button").hidden = true;
    $("#view").innerHTML = `<div class="card"><h2>Can’t reach the Java server</h2><p class="sub" style="margin:6px 0 14px">${esc(error.message)} Start it with <code>mvn compile exec:java</code>, then reload.</p><button class="btn primary" onclick="location.reload()">Reload</button></div>`;
    console.error(error);
  }
}
start();
