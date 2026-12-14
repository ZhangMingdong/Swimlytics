/* 全国游泳城市系列赛成绩查询与分析 —— 前端逻辑（原生 JS，无外部依赖） */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const api = (path) => fetch(path).then((r) => {
  if (!r.ok) throw new Error(`${r.status} ${path}`);
  return r.json();
});

const GENDER_CN = { M: "男子", F: "女子", X: "男女" };
let META = null;

function fmtTime(sec) {
  if (sec === null || sec === undefined) return "";
  if (sec >= 60) {
    const m = Math.floor(sec / 60);
    return `${m}:${(sec - m * 60).toFixed(2).padStart(5, "0")}`;
  }
  return sec.toFixed(2);
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"]/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

function table(headers, rows, opts = {}) {
  if (!rows.length) return `<div class="empty">没有数据</div>`;
  const head = headers.map((h) =>
    `<th class="${h.num ? "num" : ""}">${esc(h.label ?? h)}</th>`).join("");
  const body = rows.map((r) => {
    const tds = headers.map((h) => {
      const v = h.render ? h.render(r) : esc(r[h.key]);
      return `<td class="${h.num ? "num" : ""} ${h.cls ? h.cls : ""}">${v}</td>`;
    }).join("");
    return `<tr data-id="${r.id ?? ""}">${tds}</tr>`;
  }).join("");
  return `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

/* ---------------- Tab 切换 ---------------- */
$$("#tabs button").forEach((btn) => {
  btn.onclick = () => {
    $$("#tabs button").forEach((b) => b.classList.toggle("active", b === btn));
    $$(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${btn.dataset.tab}`));
    if (btn.dataset.tab === "station" && !window.__stationLoaded) loadStation();
    if (btn.dataset.tab === "team" && !window.__teamLoaded) loadTeam();
    if (btn.dataset.tab === "records" && !window.__recordsLoaded) loadRecords();
  };
});

/* ---------------- 元数据 ---------------- */
async function loadMeta() {
  META = await api("/api/meta");
  const t = META.totals;
  $("#subtitle").textContent =
    `${t.meets} 站 · ${t.events} 个比赛项目 · ${t.results} 条个人成绩 · ${t.relay_teams} 支接力队 · ${t.athletes} 名运动员`;
  $("#foot-meets").textContent = t.meets;

  const opt = (v, label) => `<option value="${esc(v)}">${esc(label)}</option>`;
  $("#r-gender").innerHTML = `<option value="">全部</option>` +
    META.genders.map((g) => opt(g.code, g.label)).join("");
  $("#r-age").innerHTML = `<option value="">全部</option>` +
    META.age_groups.map((a) => opt(a, a + " 岁组")).join("");
  $("#r-distance").innerHTML = META.distances.map((d) => opt(d, d + " 米")).join("");
  $("#r-stroke").innerHTML = META.strokes.map((s) => opt(s, s)).join("");

  const meetOpts = META.meets.map((m) =>
    `<option value="${m.id}">${esc(m.station)}站（${m.date}）</option>`).join("");
  $("#t-meet").innerHTML = meetOpts;
  $("#rec-meet").innerHTML = `<option value="">全部</option>` + meetOpts;
  $("#t-meet").value = META.meets.at(-1).id;
}

/* ================= 运动员查询 ================= */
let searchTimer = null;
let currentAthlete = null;

$("#athlete-q").addEventListener("input", (e) => {
  clearTimeout(searchTimer);
  const q = e.target.value.trim();
  if (!q) { $("#athlete-list").innerHTML = ""; $("#search-hint").textContent = ""; return; }
  searchTimer = setTimeout(() => doSearch(q), 220);
});

async function doSearch(q) {
  const { items } = await api(`/api/athletes/search?q=${encodeURIComponent(q)}&limit=40`);
  $("#search-hint").textContent = items.length ? `找到 ${items.length} 个匹配` : "没有匹配的运动员";
  $("#athlete-list").innerHTML = items.map((it) => {
    const bits = [];
    if (it.birth_years.length) bits.push(it.birth_years.join("/") + "年生");
    bits.push(`${it.n_meets}站`);
    if (it.n_relay_legs) bits.push(`接力${it.n_relay_legs}棒`);
    return `<button class="athlete-chip" data-name="${esc(it.name)}">
      ${esc(it.name)}<span class="meta">${bits.join(" · ")}</span></button>`;
  }).join("");
  $$(".athlete-chip").forEach((c) => {
    c.onclick = () => {
      $$(".athlete-chip").forEach((x) => x.classList.toggle("active", x === c));
      showAthlete(c.dataset.name);
    };
  });
  if (items.length) {
    const first = items[0];
    $$(".athlete-chip")[0].classList.add("active");
    showAthlete(first.name);
  }
}

async function showAthlete(name, birth) {
  const q = birth ? `?birth_year=${birth}` : "";
  const d = await api(`/api/athletes/${encodeURIComponent(name)}${q}`);
  currentAthlete = d;

  const facts = [];
  if (d.birth_years.length) facts.push("出生年 " + d.birth_years.join(" / "));
  facts.push(`参赛 ${d.n_meets} 站`);
  facts.push(`代表队：${d.teams.map(esc).join("、") || "—"}`);
  facts.push(`年龄组：${d.age_groups.join("、")}`);

  const pbs = d.pbs.map((p) => `
    <div class="pb-card">
      <div class="label">${esc(p.label)}</div>
      <div class="value">${fmtTime(p.best_sec)}</div>
      <div class="sub">共 ${p.n} 次出场</div>
    </div>`).join("");

  const seriesKeys = Object.keys(d.series).filter((k) => d.series[k].length >= 2);
  const chartPanel = seriesKeys.length ? `
    <div class="panel">
      <h3>成绩趋势 <select id="series-pick">${seriesKeys.map((k) =>
        `<option>${esc(k)}</option>`).join("")}</select></h3>
      <div id="chart-box"></div>
    </div>` : "";

  const resultRows = d.results.map((r) => {
    const splits = r.splits ? Object.values(JSON.parse(r.splits)).join(" / ") : "";
    return {
      ...r,
      event: `${GENDER_CN[r.gender]}${r.age_group}岁组${r.distance}米${r.stroke}`,
      rankTxt: r.rank ? `${r.rank}${r.field_size ? "/" + r.field_size : ""}` : (r.note || "—"),
      splits,
    };
  });

  const relayRows = d.relay_legs.map((l) => ({
    ...l,
    event: `${GENDER_CN[l.gender]}${l.age_group}岁组${l.distance}米${l.stroke}${l.stroke.includes("接力") ? "" : "接力"}`,
  }));

  $("#athlete-detail").innerHTML = `
    <div class="detail-head">
      <h2>${esc(d.name)} ${d.birth_years.length ? `<span class="tag">${d.birth_years.join("/")} 年生</span>` : ""}</h2>
      <div class="facts">${facts.join(" · ")}</div>
    </div>
    <div class="pb-grid">${pbs || '<div class="empty">暂无个人项目成绩</div>'}</div>
    ${chartPanel}
    <div class="panel">
      <h3>个人项目全部成绩（${resultRows.length} 条）</h3>
      <div class="table-wrap">
      ${table([
        { key: "meet_date", label: "日期" },
        { key: "station", label: "分站" },
        { key: "event", label: "项目" },
        { key: "rankTxt", label: "名次", render: (r) => r.rank === 1 ? `<span class="rank-1">${esc(r.rankTxt)}</span>` : esc(r.rankTxt) },
        { key: "time_str", label: "成绩", num: true },
        { key: "splits", label: "分段", cls: "dim" },
        { key: "points", label: "得分", num: true },
        { key: "team", label: "代表队" },
      ], resultRows)}
      </div>
    </div>
    ${relayRows.length ? `
    <div class="panel">
      <h3>接力出场（${relayRows.length} 棒）</h3>
      <div class="table-wrap">
      ${table([
        { key: "meet_date", label: "日期" },
        { key: "station", label: "分站" },
        { key: "event", label: "项目" },
        { key: "team", label: "代表队" },
        { key: "leg_no", label: "棒次", num: true },
        { key: "split_str", label: "本棒", num: true },
        { key: "cumulative_str", label: "累计", num: true },
        { key: "time_str", label: "队成绩", num: true },
        { key: "rank", label: "队名次", num: true },
      ], relayRows)}
      </div>
    </div>` : ""}
  `;

  if (seriesKeys.length) {
    const pick = $("#series-pick");
    const draw = () => drawChart($("#chart-box"), d.series[pick.value]);
    pick.onchange = draw;
    draw();
  }
}

function drawChart(box, points) {
  const W = box.clientWidth || 560, H = 200, P = { l: 52, r: 16, t: 14, b: 26 };
  const ys = points.map((p) => p.time_sec);
  let min = Math.min(...ys), max = Math.max(...ys);
  const pad = Math.max((max - min) * 0.25, 0.3);
  min -= pad; max += pad;
  const xs = points.map((_, i) => i);
  const sx = (i) => P.l + (points.length === 1 ? 0 :
    (i / (points.length - 1)) * (W - P.l - P.r));
  const sy = (v) => P.t + (1 - (v - min) / (max - min)) * (H - P.t - P.b);

  const path = points.map((p, i) => `${i ? "L" : "M"}${sx(i).toFixed(1)},${sy(p.time_sec).toFixed(1)}`).join(" ");
  const dots = points.map((p, i) => {
    const anchor = i === 0 ? "start" : (i === points.length - 1 ? "end" : "middle");
    return `
    <circle class="dot" cx="${sx(i).toFixed(1)}" cy="${sy(p.time_sec).toFixed(1)}" r="3.5"></circle>
    <text x="${sx(i).toFixed(1)}" y="${sy(p.time_sec) - 9}" text-anchor="${anchor}">${p.time_str}</text>
    <text x="${sx(i).toFixed(1)}" y="${H - 8}" text-anchor="${anchor}">${p.station}${p.rank ? " #" + p.rank : ""}</text>`;
  }).join("");

  const gridLines = [0, 0.5, 1].map((f) => {
    const v = min + f * (max - min);
    return `<line class="axis" x1="${P.l}" y1="${sy(v)}" x2="${W - P.r}" y2="${sy(v)}"></line>
            <text x="${P.l - 8}" y="${sy(v) + 3}" text-anchor="end">${v.toFixed(1)}</text>`;
  }).join("");

  box.innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
    ${gridLines}<path class="line" d="${path}"></path>${dots}</svg>`;
}

/* ================= 项目排行 ================= */
$("#r-go").onclick = loadRanking;

async function loadRanking() {
  const gender = $("#r-gender").value, age = $("#r-age").value;
  const dist = $("#r-distance").value, stroke = $("#r-stroke").value;
  const qs = new URLSearchParams();
  if (gender) qs.set("gender", gender);
  if (age) qs.set("age_group", age);
  qs.set("distance", dist); qs.set("stroke", stroke);

  const [{ items }, { items: cross }] = await Promise.all([
    api(`/api/rankings?${qs}&limit=30`),
    api(`/api/rankings/by-event?${qs}&limit=20`),
  ]);

  $("#rank-global").innerHTML = table([
    { key: "rank", label: "名次", num: true, render: (r) => r.rank === 1 ? `<span class="rank-1">1</span>` : r.rank },
    { key: "name", label: "姓名" },
    { key: "birth_year", label: "出生年", num: true },
    { key: "best_str", label: "最好成绩", num: true },
    { key: "team", label: "代表队" },
    { key: "stations", label: "出场分站", cls: "dim" },
  ], items);

  const grouped = {};
  cross.forEach((r) => {
    const k = `${r.station}|${r.age_group}`;
    (grouped[k] ||= []).push(r);
  });
  const rows = [];
  Object.entries(grouped).forEach(([key, list]) => {
    const [station] = key.split("|");
    list.slice(0, 3).forEach((r, i) => rows.push({
      station: i === 0 ? station : "", age: r.age_group,
      name: r.name, team: r.team, time: r.time_str, rank: r.rank,
    }));
  });
  $("#rank-stations").innerHTML = table([
    { key: "station", label: "分站" },
    { key: "age", label: "年龄组" },
    { key: "name", label: "姓名" },
    { key: "team", label: "代表队" },
    { key: "time", label: "成绩", num: true },
    { key: "rank", label: "名次", num: true },
  ], rows);
}

/* ================= 分站概览 ================= */
async function loadStation() {
  window.__stationLoaded = true;
  const s = await api("/api/stats/overview");
  $("#station-cards").innerHTML = s.by_station.map((m) => `
    <div class="station-card">
      <div class="name">${esc(m.station)}站</div>
      <div class="date">${esc(m.date)}</div>
      <div class="row"><span>个人成绩</span><b>${m.n_results}</b></div>
      <div class="row"><span>运动员</span><b>${m.n_athletes}</b></div>
      <div class="row"><span>代表队</span><b>${m.n_teams}</b></div>
    </div>`).join("");

  $("#station-scale").innerHTML = table([
    { key: "station", label: "分站" },
    { key: "date", label: "日期" },
    { key: "n_results", label: "个人成绩", num: true },
    { key: "n_athletes", label: "运动员", num: true },
    { key: "n_teams", label: "代表队", num: true },
  ], s.by_station);

  $("#station-events").innerHTML = table([
    { key: "distance", label: "距离(米)", num: true },
    { key: "stroke", label: "泳姿" },
    { key: "n_entries", label: "出场人次", num: true },
    { key: "n_athletes", label: "运动员数", num: true },
  ], s.by_event);
}

/* ================= 团体总分 ================= */
async function loadTeam() {
  window.__teamLoaded = true;
  await renderTeam();
}
$("#t-go").onclick = renderTeam;

async function renderTeam() {
  const id = $("#t-meet").value;
  const { items } = await api(`/api/team-totals?meet_id=${id}`);
  const groups = [["F", "女子团体总分"], ["M", "男子团体总分"], ["X", "团体总分"]];
  $("#team-tables").innerHTML = groups.map(([g, title]) => {
    const list = items.filter((x) => x.gender === g);
    return `<div><h3>${title}</h3><div class="table-wrap">${table([
      { key: "rank", label: "名次", num: true, render: (r) => r.rank && r.rank <= 3 ? `<span class="rank-1">${r.rank}</span>` : esc(r.rank ?? "") },
      { key: "team", label: "代表队" },
      { key: "total", label: "总分", num: true, render: (r) => r.total.toFixed(2) },
    ], list)}</div></div>`;
  }).join("");
}

/* ================= 新创纪录 ================= */
async function loadRecords() {
  window.__recordsLoaded = true;
  await renderRecords();
}
$("#rec-go").onclick = renderRecords;

async function renderRecords() {
  const id = $("#rec-meet").value;
  const { items } = await api(`/api/records${id ? "?meet_id=" + id : ""}`);
  $("#records-table").innerHTML = table([
    { key: "meet_date", label: "日期" },
    { key: "station", label: "分站" },
    { key: "gender", label: "性别", render: (r) => GENDER_CN[r.gender] || "" },
    { key: "age_group", label: "年龄组" },
    { key: "event_name", label: "项目" },
    { key: "new_time", label: "新纪录", num: true },
    { key: "old_time", label: "原纪录", num: true, cls: "dim" },
    { key: "category", label: "类别" },
    { key: "creators", label: "创造者" },
    { key: "team", label: "代表队" },
  ], items);
}

/* ---------------- 启动 ---------------- */
loadMeta().then(() => {
  loadRanking();
});
