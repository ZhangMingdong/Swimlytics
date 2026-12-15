/* 全国游泳城市系列赛成绩查询与分析 —— 纯静态版前端
 * 数据来自 ./data/*.json（由 export_static.py 从 SQLite 导出），全部查询在浏览器内存里完成，
 * 不需要任何后端服务，可直接放在 GitHub Pages / Cloudflare Pages / 任意静态托管上。
 *
 * JSON 字段缩写：
 *   results: nm 姓名 / by 出生年 / g 性别 / ag 年龄组 / d 距离 / s 泳姿 / rk 名次
 *            tm 成绩串 / tc 成绩秒 / pt 得分 / nt 备注 / sp 分段 / fz 该项目总人数
 *            stn 分站 / dt 日期 / mid 站 id / eid 项目 id
 *   legs:    nm 姓名 / by 出生年 / no 棒次 / sp 本棒 / cum 累计 / team 队 / rk 队名次
 *            ts 队成绩 / g ag d s 项目 / stn dt mid
 */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const GENDER_CN = { M: "男子", F: "女子", X: "男女" };

const DATA = { meta: null, results: [], legs: [], extra: null, odds: [] };
let NAME_IDX = null;          // 姓名 -> { rs, legs }
let META = null;

const get = (url) => fetch(url).then((r) => {
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.json();
});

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

function table(headers, rows) {
  if (!rows.length) return `<div class="empty">没有数据</div>`;
  const head = headers.map((h) =>
    `<th class="${h.num ? "num" : ""}">${esc(h.label ?? h)}</th>`).join("");
  const body = rows.map((r) => {
    const tds = headers.map((h) => {
      const v = h.render ? h.render(r) : esc(r[h.key]);
      return `<td class="${h.num ? "num" : ""} ${h.cls ? h.cls : ""}">${v}</td>`;
    }).join("");
    return `<tr>${tds}</tr>`;
  }).join("");
  return `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

/* 转成与原后端 API 一致的字段名，渲染逻辑复用 */
const asResult = (r) => ({
  id: r.id, station: r.stn, meet_date: r.dt, meet_id: r.mid,
  gender: r.g, age_group: r.ag, distance: r.d, stroke: r.s,
  team: r.team, birth_year: r.by, rank: r.rk,
  time_str: r.tm, time_sec: r.tc, points: r.pt, note: r.nt,
  splits: r.sp ? JSON.stringify(r.sp) : null,
  event_id: r.eid, field_size: r.fz,
});

const asLeg = (l) => ({
  id: `${l.mid}-${l.nm}-${l.no}`, name: l.nm, birth_year: l.by, leg_no: l.no,
  split_str: l.sp, cumulative_str: l.cum, team: l.team, rank: l.rk,
  time_str: l.ts, gender: l.g, age_group: l.ag, distance: l.d, stroke: l.s,
  station: l.stn, meet_date: l.dt,
});

/* ---------------- 启动 ---------------- */
async function boot() {
  try {
    const [meta, results, legs, extra, odds] = await Promise.all([
      get("./data/meta.json"), get("./data/results.json"),
      get("./data/relays.json"), get("./data/extra.json"),
      get("./data/odds.json"),
    ]);
    Object.assign(DATA, { meta, results, legs, extra, odds: odds.cells });
    META = meta;

    NAME_IDX = new Map();
    const slot = (n) => {
      let s = NAME_IDX.get(n);
      if (!s) { s = { rs: [], legs: [] }; NAME_IDX.set(n, s); }
      return s;
    };
    results.forEach((r) => { if (r.nm) slot(r.nm).rs.push(r); });
    legs.forEach((l) => { if (l.nm) slot(l.nm).legs.push(l); });

    initMeta();
    loadRanking();
  } catch (e) {
    $("#subtitle").textContent = `数据加载失败：${e.message}（请确认 data/*.json 已生成）`;
  }
}

function initMeta() {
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

/* ---------------- Tab 切换 ---------------- */
$$("#tabs button").forEach((btn) => {
  btn.onclick = () => {
    $$("#tabs button").forEach((b) => b.classList.toggle("active", b === btn));
    $$(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${btn.dataset.tab}`));
    if (btn.dataset.tab === "station") loadStation();
    if (btn.dataset.tab === "team") renderTeam();
    if (btn.dataset.tab === "records") renderRecords();
    if (btn.dataset.tab === "odds") loadOdds();
  };
});

/* ================= 运动员查询 ================= */
let searchTimer = null;

$("#athlete-q").addEventListener("input", (e) => {
  clearTimeout(searchTimer);
  const q = e.target.value.trim();
  if (!q) { $("#athlete-list").innerHTML = ""; $("#search-hint").textContent = ""; return; }
  searchTimer = setTimeout(() => doSearch(q), 180);
});

function searchNames(q) {
  const ql = q.toLowerCase();
  const hits = [];
  for (const [name, s] of NAME_IDX) {
    if (!name.toLowerCase().includes(ql)) continue;
    const rs = s.rs.map(asResult);
    const meets = new Set(rs.map((r) => r.meet_id));
    const births = [...new Set(rs.map((r) => r.birth_year).filter(Boolean))].sort((a, b) => a - b);
    hits.push({
      name,
      birth_years: births,
      n_meets: meets.size,
      n_results: rs.length,
      teams: [...new Set(rs.map((r) => r.team).filter(Boolean))],
      age_groups: [...new Set(rs.map((r) => r.age_group))].sort(),
      n_relay_legs: s.legs.length,
    });
  }
  hits.sort((a, b) => (b.name === q) - (a.name === q)
    || b.n_meets - a.n_meets || b.n_results - a.n_results);
  return hits.slice(0, 40);
}

function doSearch(q) {
  const items = searchNames(q);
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
    $$(".athlete-chip")[0].classList.add("active");
    showAthlete(items[0].name);
  }
}

function athleteDetail(name, birth) {
  const slot = NAME_IDX.get(name);
  if (!slot) return null;
  let res = slot.rs.map(asResult);
  if (birth) res = res.filter((r) => r.birth_year === Number(birth));
  res.sort((a, b) => a.meet_date.localeCompare(b.meet_date)
    || a.distance - b.distance || a.stroke.localeCompare(b.stroke));

  const pbsMap = new Map();
  res.forEach((r) => {
    if (r.time_sec == null) return;
    const k = `${r.gender}|${r.distance}|${r.stroke}`;
    const cur = pbsMap.get(k);
    if (!cur) pbsMap.set(k, { gender: r.gender, distance: r.distance, stroke: r.stroke, best_sec: r.time_sec, n: 1 });
    else { cur.n += 1; if (r.time_sec < cur.best_sec) cur.best_sec = r.time_sec; }
  });
  const pbs = [...pbsMap.values()]
    .sort((a, b) => a.distance - b.distance || a.stroke.localeCompare(b.stroke));
  pbs.forEach((p) => {
    p.best_str = fmtTime(p.best_sec);
    p.label = `${GENDER_CN[p.gender]}${p.distance}米${p.stroke}`;
  });

  const series = {};
  res.forEach((r) => {
    if (r.time_sec == null) return;
    const key = `${GENDER_CN[r.gender]}${r.distance}米${r.stroke}`;
    (series[key] ||= []).push({
      date: r.meet_date, station: r.station, time_sec: r.time_sec,
      time_str: r.time_str, rank: r.rank, points: r.points,
    });
  });

  const legs = slot.legs.map(asLeg).sort((a, b) => a.meet_date.localeCompare(b.meet_date));
  return {
    name,
    birth_years: [...new Set(res.map((r) => r.birth_year).filter(Boolean))].sort((a, b) => a - b),
    teams: [...new Set(res.map((r) => r.team).filter(Boolean))].sort(),
    age_groups: [...new Set(res.map((r) => r.age_group))].sort(),
    n_meets: new Set(res.map((r) => r.meet_id)).size,
    results: res,
    relay_legs: legs,
    pbs,
    series,
  };
}

function showAthlete(name, birth) {
  const d = athleteDetail(name, birth);
  if (!d) return;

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

  const resultRows = d.results.map((r) => ({
    ...r,
    event: `${GENDER_CN[r.gender]}${r.age_group}岁组${r.distance}米${r.stroke}`,
    rankTxt: r.rank ? `${r.rank}${r.field_size ? "/" + r.field_size : ""}` : (r.note || "—"),
    splits: r.splits ? Object.values(JSON.parse(r.splits)).join(" / ") : "",
  }));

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

function loadRanking() {
  const gender = $("#r-gender").value, age = $("#r-age").value;
  const dist = Number($("#r-distance").value), stroke = $("#r-stroke").value;

  const pool = DATA.results.filter((r) =>
    r.d === dist && r.s === stroke && r.tc != null
    && (!gender || r.g === gender) && (!age || r.ag === age));

  // 跨站最好成绩：同名+同出生年取个人最好
  const best = new Map();
  pool.forEach((r) => {
    const k = `${r.nm}|${r.by ?? ""}`;
    const cur = best.get(k);
    if (!cur) best.set(k, { name: r.nm, birth_year: r.by, team: r.team, best_sec: r.tc, stns: new Set([r.stn]) });
    else {
      cur.stns.add(r.stn);
      if (r.tc < cur.best_sec) { cur.best_sec = r.tc; cur.team = r.team; }
    }
  });
  const items = [...best.values()].sort((a, b) => a.best_sec - b.best_sec).slice(0, 30)
    .map((it, i) => ({
      rank: i + 1, name: it.name, birth_year: it.birth_year,
      best_str: fmtTime(it.best_sec), team: it.team,
      stations: [...it.stns].join("、"),
    }));

  $("#rank-global").innerHTML = table([
    { key: "rank", label: "名次", num: true, render: (r) => r.rank === 1 ? `<span class="rank-1">1</span>` : r.rank },
    { key: "name", label: "姓名" },
    { key: "birth_year", label: "出生年", num: true },
    { key: "best_str", label: "最好成绩", num: true },
    { key: "team", label: "代表队" },
    { key: "stations", label: "出场分站", cls: "dim" },
  ], items);

  // 各站成绩对比：分站内按名次，每个（分站×年龄组）取前三
  const cross = pool.filter((r) => r.rk != null)
    .sort((a, b) => a.ag.localeCompare(b.ag) || a.rk - b.rk || a.tc - b.tc)
    .map((r) => ({
      station: r.stn, age_group: r.ag, name: r.nm, team: r.team,
      time_str: r.tm, rank: r.rk,
    }));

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
function loadStation() {
  const s = DATA.extra.overview;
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
$("#t-go").onclick = renderTeam;

function renderTeam() {
  const id = Number($("#t-meet").value);
  const items = DATA.extra.team_totals.filter((x) => x.mid === id);
  const groups = [["F", "女子团体总分"], ["M", "男子团体总分"], ["X", "团体总分"]];
  $("#team-tables").innerHTML = groups.map(([g, title]) => {
    const list = items.filter((x) => x.g === g)
      .map((x) => ({ rank: x.rk, team: x.team, total: x.total }));
    return `<div><h3>${title}</h3><div class="table-wrap">${table([
      { key: "rank", label: "名次", num: true, render: (r) => r.rank && r.rank <= 3 ? `<span class="rank-1">${r.rank}</span>` : esc(r.rank ?? "") },
      { key: "team", label: "代表队" },
      { key: "total", label: "总分", num: true, render: (r) => r.total.toFixed(2) },
    ], list)}</div></div>`;
  }).join("");
}

/* ================= 新创纪录 ================= */
$("#rec-go").onclick = renderRecords;

function renderRecords() {
  const id = Number($("#rec-meet").value);
  const items = DATA.extra.records
    .filter((x) => !id || x.mid === id)
    .map((x) => ({
      meet_date: x.dt, station: x.stn, gender: x.g, age_group: x.ag,
      event_name: x.ev, new_time: x.nt, old_time: x.ot,
      category: x.cat, creators: x.by_names, team: x.team,
    }));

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

/* ================= 拿牌概率 ================= */
$("#o-go").onclick = loadOdds;

function ageSpan(ag) {
  const m = /^(\d+)-(\d+)$/.exec(ag || "");
  return m ? [Number(m[1]), Number(m[2])] : null;
}

const pbar = (p) => {
  const w = Math.max(1.5, Math.min(100, p * 100));
  return `<div class="pbar"><i style="width:${w.toFixed(1)}%"></i><b>${(p * 100).toFixed(0)}%</b></div>`;
};

const LEVEL_CLS = {
  "几乎必有牌": "lv-easy", "极易拿牌": "lv-easy",
  "较易拿牌": "lv-mid", "一般": "lv-mid", "竞争激烈": "lv-hard",
};

function medalLevel(p) {
  if (p >= 0.95) return "几乎必有牌";
  if (p >= 0.75) return "极易拿牌";
  if (p >= 0.50) return "较易拿牌";
  if (p >= 0.30) return "一般";
  return "竞争激烈";
}

function ageMatches(age, ag, isRelay, legCount) {
  const sp = ageSpan(ag);
  if (!sp) return false;
  const [a, b] = sp;
  if (isRelay && a >= 100) {
    const n = legCount || 4;
    return a <= n * age && n * age <= b;
  }
  return a <= age && age <= b;
}

function computeOdds(age, gender, type) {
  const groups = [];
  const fields = new Map();          // relay|gender|dist|stroke -> {legCount, cells}
  for (const [station, date, g, dist, stroke, ag, n, isRelay, legCount] of DATA.odds) {
    if (type === "individual" && isRelay) continue;
    if (type === "relay" && !isRelay) continue;
    if (gender && g !== gender && g !== "X") continue;
    if (!ageMatches(age, ag, isRelay, legCount)) continue;
    groups.push({ station, date, age_group: ag, is_relay: !!isRelay });
    const key = `${isRelay}|${g}|${dist}|${stroke}`;
    let slot = fields.get(key);
    if (!slot) fields.set(key, slot = { legCount, cells: [] });
    slot.cells.push({ station, date, n });
  }

  const items = [];
  for (const [key, slot] of fields) {
    const [isRelay, g, dist, stroke] = key.split("|");
    const relay = isRelay === "1";
    const vals = slot.cells.map((x) => x.n).filter((n) => n > 0);
    if (!vals.length) continue;
    const k = vals.length;
    const avg = (f) => vals.reduce((s, n) => s + f(n), 0) / k;
    const p_gold = avg((n) => 1 / n);
    const p_silver = avg((n) => Math.min(2, n) / n);
    const p_bronze = avg((n) => Math.min(3, n) / n);
    const legs = slot.legCount || (relay ? 4 : 1);
    items.push({
      gender: g, distance: Number(dist), stroke,
      is_relay: relay, leg_count: relay ? legs : 0,
      kind: relay ? "接力" : "个人",
      unit: relay ? "队" : "人",
      title: relay
        ? `${legs}X${dist}米${stroke}${stroke.includes("接力") ? "" : "接力"}`
        : `${dist}米${stroke}`,
      is_fun: stroke === "潜水捞物" || stroke === "浮标救生接力",
      n_stations: k,
      avg_field: Math.round((vals.reduce((a, b) => a + b, 0) / k) * 100) / 100,
      min_field: Math.min(...vals), max_field: Math.max(...vals),
      p_gold, p_silver, p_bronze,
      level: medalLevel(p_bronze),
      detail: slot.cells.slice().sort((a, b) => (a.date || "").localeCompare(b.date || "")),
    });
  }
  items.sort((a, b) => b.p_bronze - a.p_bronze || a.avg_field - b.avg_field);

  const all = items.flatMap((it) => it.detail.map((d) => d.n)).filter((n) => n > 0);
  return {
    age, gender,
    groups: groups.sort((a, b) => (a.date || "").localeCompare(b.date || "")),
    summary: {
      n_events: items.length,
      n_individual: items.filter((x) => !x.is_relay).length,
      n_relay: items.filter((x) => x.is_relay).length,
      avg_field: all.length ? Math.round((all.reduce((a, b) => a + b, 0) / all.length) * 100) / 100 : 0,
      n_easy_events: items.filter((x) => x.p_bronze >= 0.95).length,
      n_tough_events: items.filter((x) => x.p_bronze < 0.5).length,
    },
    items,
  };
}

function renderOdds(d) {
  const indG = [...new Set(d.groups.filter((g) => !g.is_relay).map((g) => g.age_group))];
  const relayG = [...new Set(d.groups.filter((g) => g.is_relay).map((g) => g.age_group))];
  const gLabel = indG.length === 1 ? `${indG[0]} 岁组`
    : (indG.length ? `不统一（${indG.join(" / ")}）` : "—");
  const relayNote = relayG.length ? `；接力：${relayG.join(" / ")}` : "";

  $("#odds-summary").innerHTML = [
    ["年龄组", gLabel + relayNote],
    ["可报项目", `${d.summary.n_events} 个（个人 ${d.summary.n_individual} · 接力 ${d.summary.n_relay}）`],
    ["平均参赛规模", `${d.summary.avg_field} 人/队`],
    ["报名即得牌（铜牌≥95%）", `${d.summary.n_easy_events} 个`],
    ["竞争激烈（铜牌<50%）", `${d.summary.n_tough_events} 个`],
  ].map(([k, v]) => `
    <div class="pb-card"><div class="label">${esc(k)}</div><div class="value">${esc(v)}</div></div>`).join("");

  const withGender = !d.gender;
  const rows = d.items.map((it, i) => ({
    ...it,
    no: i + 1,
    name: `${withGender ? GENDER_CN[it.gender] + " " : ""}${it.title}${it.is_fun ? "（趣味）" : ""}`,
    kindTxt: it.kind + (it.is_relay ? ` · ${it.leg_count}人` : ""),
    range: it.min_field === it.max_field ? `${it.min_field}` : `${it.min_field}–${it.max_field}`,
    scale: `${it.avg_field} ${it.unit}`,
    fieldTip: it.detail.map((x) => `${x.station} ${x.n}${it.unit}`).join(" · "),
  }));

  $("#odds-table").innerHTML = table([
    { key: "no", label: "#", num: true, cls: "dim" },
    { key: "kindTxt", label: "类型", cls: "dim" },
    { key: "name", label: "项目" },
    { key: "n_stations", label: "举办站数", num: true,
      render: (r) => `<span title="${esc(r.fieldTip)}">${r.n_stations}</span>` },
    { key: "scale", label: "平均规模", num: true },
    { key: "range", label: "规模范围", num: true },
    { key: "p_gold", label: "金牌", cls: "num", render: (r) => pbar(r.p_gold) },
    { key: "p_silver", label: "银牌以上", cls: "num", render: (r) => pbar(r.p_silver) },
    { key: "p_bronze", label: "铜牌以上", cls: "num", render: (r) => pbar(r.p_bronze) },
    { key: "level", label: "结论", render: (r) => `<span class="lv ${LEVEL_CLS[r.level] || ""}">${esc(r.level)}</span>` },
  ], rows);
}

function loadOdds() {
  const age = Math.max(10, Math.min(99, parseInt($("#o-age").value || "40", 10)));
  const gender = $("#o-gender").value;
  const type = $("#o-type").value;
  const d = computeOdds(age, gender, type);
  if (!d.items.length) {
    $("#odds-summary").innerHTML = "";
    $("#odds-table").innerHTML = `<div class="empty">${age} 岁没有对应的年龄组（本届设 18–24 至 65–67 岁共 10 个组）</div>`;
    $("#o-hint").textContent = "";
    return;
  }
  const ig = [...new Set(d.groups.filter((g) => !g.is_relay).map((g) => g.age_group))];
  $("#o-hint").textContent = `${age} 岁 → ${ig.length ? ig.join(" / ") + " 岁组" : "无个人项目，仅接力"}`;
  renderOdds(d);
}

boot();
