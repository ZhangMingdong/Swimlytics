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

/* ---------------- 多语言（中文 / English） ---------------- */
const EN = {
  "全国游泳城市系列赛 · 成绩查询与分析": "National Swimming City Series · Results & Analytics",
  "正在加载数据…": "Loading data…",
  "运动员查询": "Athletes", "项目排行": "Event Rankings", "分站概览": "Stations",
  "团体总分": "Team Totals", "新创纪录": "New Records", "拿牌概率": "Medal Odds",
  "查询": "Search", "计算": "Calculate", "参赛年龄": "Age", "全部": "All",
  "男子": "Men", "女子": "Women", "男女": "Mixed",
  "跨站最好成绩排行": "Best time across stations",
  "各站成绩对比（按名次）": "Per-station results (by rank)",
  "各站参赛规模": "Entries per station",
  "项目分布（全站汇总）": "Event distribution (all stations)",
  "该年龄可报的全部个人项目（按铜牌概率从高到低，越往下越难拿牌）":
    "All individual events open to this age (sorted by bronze odds; harder towards the bottom)",
  "数据来源：各分站官方成绩册 PDF（": "Source: official result books (PDF) of the ",
  "站）· 纯静态网页版，数据在浏览器内查询 · 仅供训练分析参考":
    " stations · static page, queried inside your browser · for training analysis only",
  "开发者：": "Developer: ",
  "没有数据": "No data", "暂无个人项目成绩": "No individual results yet",
  "成绩趋势": "Time progression",
  "输入姓名或姓名片段，如：白洁 / 张": "Type a name or part of it, e.g. 白洁 / 张",
  "日期": "Date", "分站": "Station", "项目": "Event", "名次": "Rank", "成绩": "Time",
  "分段": "Splits", "得分": "Points", "代表队": "Club", "姓名": "Name", "出生年": "Born",
  "最好成绩": "Best", "出场分站": "Stations", "棒次": "Leg", "本棒": "Split",
  "累计": "Cumulative", "队成绩": "Team time", "队名次": "Team rank",
  "距离(米)": "Distance (m)", "出场人次": "Entries", "运动员数": "Swimmers",
  "个人成绩": "Results", "运动员": "Swimmers", "总分": "Points",
  "新纪录": "New record", "原纪录": "Previous", "类别": "Category", "创造者": "Swimmers",
  "年龄组": "Age group", "性别": "Gender", "泳姿": "Stroke", "距离": "Distance",
  "固定项目数": "Fixed events", "无人报名 · 报名即金牌": "No entrants → free gold",
  "金牌必得（全站都 0 人）": "Gold guaranteed (0 in all stations)",
  "一个牌都拿不到（全站都≥3 人）": "No medal possible (≥3 everywhere)",
  "各站现有报名平均": "Avg entrants per station",
  "无人报名站": "Empty stations", "平均现有": "Avg now", "平均含你": "Avg with you",
  "现有人数范围": "Range", "金牌": "Gold", "银牌以上": "Silver+", "铜牌以上": "Bronze+",
  "结论": "Verdict",
  "几乎必有牌": "Almost certain", "极易拿牌": "Very easy", "较易拿牌": "Easy",
  "一般": "Average", "竞争激烈": "Competitive",
};

const STATION_EN = {
  "深圳": "Shenzhen", "厦门": "Xiamen", "重庆": "Chongqing", "江阴": "Jiangyin",
  "延安": "Yan'an", "成都": "Chengdu", "合肥": "Hefei", "烟台": "Yantai",
  "沈阳": "Shenyang", "青岛": "Qingdao",
};
const STROKE_EN = {
  "自由泳": "Freestyle", "仰泳": "Backstroke", "蛙泳": "Breaststroke",
  "蝶泳": "Butterfly", "个人混合泳": "Individual Medley",
  "潜水捞物": "Underwater Retrieval", "浮标救生接力": "Buoy Rescue Relay",
};
const GENDER_EN = { M: "Men", F: "Women", X: "Mixed" };

const LANG = { code: localStorage.getItem("swimlang") || "zh" };
const isEN = () => LANG.code === "en";
const tr = (s) => (isEN() ? (EN[s] ?? s) : s);
const stName = (s) => (isEN() ? (STATION_EN[s] || s) : s);
const skName = (s) => (isEN() ? (STROKE_EN[s] || s) : s);
const gName = (g) => (isEN() ? (GENDER_EN[g] || g) : (GENDER_CN[g] || g));
const ageLabel = (ag) => (isEN() ? ag : `${ag} 岁组`);
const evLabel = (g, ag, dist, stroke, relay) => (isEN()
  ? `${GENDER_EN[g] || g} · ${ag} · ${dist}m ${skName(stroke)}${relay ? " relay" : ""}`
  : `${GENDER_CN[g]}${ageLabel(ag)}${dist}米${stroke}${relay ? "接力" : ""}`);
const evShort = (g, dist, stroke) => (isEN()
  ? `${GENDER_EN[g] || g} ${dist}m ${skName(stroke)}`
  : `${GENDER_CN[g]}${dist}米${stroke}`);

// 把成绩册里的中文项目名（如「200米仰泳」「4X50米自由泳接力」）按语言改写
function evNameFromCN(s) {
  if (!isEN() || !s) return s;
  return s
    .replace(/男子/g, "Men ").replace(/女子/g, "Women ").replace(/男女/g, "Mixed ")
    .replace(/个人混合泳/g, "IM")
    .replace(/自由泳/g, "Freestyle").replace(/仰泳/g, "Backstroke")
    .replace(/蛙泳/g, "Breaststroke").replace(/蝶泳/g, "Butterfly")
    .replace(/潜水捞物/g, "Underwater Retrieval").replace(/浮标救生/g, "Buoy Rescue")
    .replace(/接力/g, " Relay")
    .replace(/(\d+(?:\.\d+)?)\s*米/g, "$1m ")
    .replace(/\s+/g, " ").trim();
}

const NOTE_ZH = `口径：单项清单是固定的（男子 13 项、女子 13 项），共 10 站。成绩册里查不到「某站 × 某项」的记录，说明该站该项<b>无人报名</b>（0 人），
      而不是没设这个项目（例外：<b>50 米潜水捞物只设到 45-49 岁组</b>，50 岁以上不设该项，直接不出现在列表里）。概率按<b>最保守假设</b>：你报名后就是最后一名。原有 n 人、加你共 n+1 人时，只有 n=0 才拿金牌（你一个人跑完就是冠军），
      n=1 只能是银牌，n=2 只能是铜牌，n≥3 就没有奖牌。因此某站某项 N 站 0 人，金牌概率就是 N/10。人数只统计有有效成绩者（DNS/DSQ/DNF 已剔除）。`;
const NOTE_EN = `Method: the event list is fixed (13 men's events, 13 women's events) across 10 stations. If a station × event pair is missing from the result book, it means
      <b>nobody entered</b> (0 swimmers) — not that the event was cancelled (exception: <b>50 m underwater retrieval is only offered up to the 45-49 age group</b>; older groups skip it entirely).
      Odds assume the <b>most conservative case</b>: you finish last. With n existing entrants plus you (n+1 in total), you only win gold when n=0, silver when n=1, bronze when n=2, and no medal at all when n≥3.
      So if an event has 0 entrants in N of the 10 stations, your gold chance is N/10. Only swimmers with a valid time are counted (DNS/DSQ/DNF excluded).`;

function applyI18n() {
  document.documentElement.lang = isEN() ? "en" : "zh-CN";
  document.title = isEN()
    ? "National Swimming City Series · Results & Analytics"
    : "全国游泳城市系列赛 · 成绩查询与分析";
  $$("[data-i18n]").forEach((el) => { el.textContent = tr(el.dataset.i18n); });
  $$("[data-i18n-ph]").forEach((el) => { el.placeholder = tr(el.dataset.i18nPh); });
  const note = $("#odds-note");
  if (note) note.innerHTML = isEN() ? NOTE_EN : NOTE_ZH;
  const btn = $("#lang-btn");
  if (btn) btn.textContent = isEN() ? "中文" : "EN";
}

const DATA = { meta: null, results: [], legs: [], extra: null, odds: null };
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
  if (!rows.length) return `<div class="empty">${tr("没有数据")}</div>`;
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
    Object.assign(DATA, { meta, results, legs, extra, odds });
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
  $("#subtitle").textContent = isEN()
    ? `${t.meets} stations · ${t.events} events · ${t.results} individual results · ${t.relay_teams} relay teams · ${t.athletes} athletes`
    : `${t.meets} 站 · ${t.events} 个比赛项目 · ${t.results} 条个人成绩 · ${t.relay_teams} 支接力队 · ${t.athletes} 名运动员`;
  $("#foot-meets").textContent = t.meets;

  const opt = (v, label) => `<option value="${esc(v)}">${esc(label)}</option>`;
  $("#r-gender").innerHTML = `<option value="">${tr("全部")}</option>` +
    META.genders.map((g) => opt(g.code, gName(g.code))).join("");
  $("#r-age").innerHTML = `<option value="">${tr("全部")}</option>` +
    META.age_groups.map((a) => opt(a, ageLabel(a))).join("");
  $("#r-distance").innerHTML = META.distances.map((d) => opt(d, isEN() ? d + " m" : d + " 米")).join("");
  $("#r-stroke").innerHTML = META.strokes.map((s) => opt(s, skName(s))).join("");

  const meetOpts = META.meets.map((m) =>
    `<option value="${m.id}">${esc(stName(m.station))}${isEN() ? " (" : "站（"}${m.date}${isEN() ? ")" : "）"}</option>`).join("");
  $("#t-meet").innerHTML = meetOpts;
  $("#rec-meet").innerHTML = `<option value="">${tr("全部")}</option>` + meetOpts;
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

let lastQuery = "", lastName = null, lastBirth = null;

function doSearch(q) {
  lastQuery = q;
  const items = searchNames(q);
  $("#search-hint").textContent = items.length
    ? (isEN() ? `${items.length} match${items.length > 1 ? "es" : ""}` : `找到 ${items.length} 个匹配`)
    : (isEN() ? "No matching athlete" : "没有匹配的运动员");
  $("#athlete-list").innerHTML = items.map((it) => {
    const bits = [];
    if (it.birth_years.length) bits.push(it.birth_years.join("/") + (isEN() ? "" : "年生"));
    bits.push(isEN() ? `${it.n_meets} meet${it.n_meets > 1 ? "s" : ""}` : `${it.n_meets}站`);
    if (it.n_relay_legs) bits.push(isEN() ? `${it.n_relay_legs} relay leg${it.n_relay_legs > 1 ? "s" : ""}` : `接力${it.n_relay_legs}棒`);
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
    p.label = evShort(p.gender, p.distance, p.stroke);
  });

  const series = {};
  res.forEach((r) => {
    if (r.time_sec == null) return;
    const key = evShort(r.gender, r.distance, r.stroke);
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
  lastName = name; lastBirth = birth;
  const d = athleteDetail(name, birth);
  if (!d) return;

  const facts = [];
  if (d.birth_years.length) facts.push((isEN() ? "Born " : "出生年 ") + d.birth_years.join(" / "));
  facts.push(isEN() ? `${d.n_meets} meet${d.n_meets > 1 ? "s" : ""}` : `参赛 ${d.n_meets} 站`);
  facts.push((isEN() ? "Club: " : "代表队：") + (d.teams.map(esc).join(isEN() ? ", " : "、") || "—"));
  facts.push((isEN() ? "Age group: " : "年龄组：") + d.age_groups.join(isEN() ? ", " : "、"));

  const pbs = d.pbs.map((p) => `
    <div class="pb-card">
      <div class="label">${esc(p.label)}</div>
      <div class="value">${fmtTime(p.best_sec)}</div>
      <div class="sub">${isEN() ? `${p.n} swim${p.n > 1 ? "s" : ""}` : `共 ${p.n} 次出场`}</div>
    </div>`).join("");

  const seriesKeys = Object.keys(d.series).filter((k) => d.series[k].length >= 2);
  const chartPanel = seriesKeys.length ? `
    <div class="panel">
      <h3>${tr("成绩趋势")} <select id="series-pick">${seriesKeys.map((k) =>
        `<option>${esc(k)}</option>`).join("")}</select></h3>
      <div id="chart-box"></div>
    </div>` : "";

  const resultRows = d.results.map((r) => ({
    ...r,
    event: evLabel(r.gender, r.age_group, r.distance, r.stroke, false),
    rankTxt: r.rank ? `${r.rank}${r.field_size ? "/" + r.field_size : ""}` : (r.note || "—"),
    splits: r.splits ? Object.values(JSON.parse(r.splits)).join(" / ") : "",
  }));

  const relayRows = d.relay_legs.map((l) => ({
    ...l,
    event: evLabel(l.gender, l.age_group, l.distance, l.stroke, !l.stroke.includes("接力")),
  }));

  $("#athlete-detail").innerHTML = `
    <div class="detail-head">
      <h2>${esc(d.name)} ${d.birth_years.length ? `<span class="tag">${d.birth_years.join("/")}${isEN() ? "" : " 年生"}</span>` : ""}</h2>
      <div class="facts">${facts.join(" · ")}</div>
    </div>
    <div class="pb-grid">${pbs || `<div class="empty">${tr("暂无个人项目成绩")}</div>`}</div>
    ${chartPanel}
    <div class="panel">
      <h3>${isEN() ? `All individual results (${resultRows.length})` : `个人项目全部成绩（${resultRows.length} 条）`}</h3>
      <div class="table-wrap">
      ${table([
        { key: "meet_date", label: tr("日期") },
        { key: "station", label: tr("分站"), render: (r) => esc(stName(r.station)) },
        { key: "event", label: tr("项目") },
        { key: "rankTxt", label: tr("名次"), render: (r) => r.rank === 1 ? `<span class="rank-1">${esc(r.rankTxt)}</span>` : esc(r.rankTxt) },
        { key: "time_str", label: tr("成绩"), num: true },
        { key: "splits", label: tr("分段"), cls: "dim" },
        { key: "points", label: tr("得分"), num: true },
        { key: "team", label: tr("代表队") },
      ], resultRows)}
      </div>
    </div>
    ${relayRows.length ? `
    <div class="panel">
      <h3>${isEN() ? `Relay legs (${relayRows.length})` : `接力出场（${relayRows.length} 棒）`}</h3>
      <div class="table-wrap">
      ${table([
        { key: "meet_date", label: tr("日期") },
        { key: "station", label: tr("分站"), render: (r) => esc(stName(r.station)) },
        { key: "event", label: tr("项目") },
        { key: "team", label: tr("代表队") },
        { key: "leg_no", label: tr("棒次"), num: true },
        { key: "split_str", label: tr("本棒"), num: true },
        { key: "cumulative_str", label: tr("累计"), num: true },
        { key: "time_str", label: tr("队成绩"), num: true },
        { key: "rank", label: tr("队名次"), num: true },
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
    <text x="${sx(i).toFixed(1)}" y="${H - 8}" text-anchor="${anchor}">${stName(p.station)}${p.rank ? " #" + p.rank : ""}</text>`;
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
    { key: "rank", label: tr("名次"), num: true, render: (r) => r.rank === 1 ? `<span class="rank-1">1</span>` : r.rank },
    { key: "name", label: tr("姓名") },
    { key: "birth_year", label: tr("出生年"), num: true },
    { key: "best_str", label: tr("最好成绩"), num: true },
    { key: "team", label: tr("代表队") },
    { key: "stations", label: tr("出场分站"), cls: "dim", render: (r) => esc(r.stations.split("、").map(stName).join(isEN() ? ", " : "、")) },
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
    { key: "station", label: tr("分站"), render: (r) => esc(stName(r.station)) },
    { key: "age", label: tr("年龄组") },
    { key: "name", label: tr("姓名") },
    { key: "team", label: tr("代表队") },
    { key: "time", label: tr("成绩"), num: true },
    { key: "rank", label: tr("名次"), num: true },
  ], rows);
}

/* ================= 分站概览 ================= */
function loadStation() {
  const s = DATA.extra.overview;
  $("#station-cards").innerHTML = s.by_station.map((m) => `
    <div class="station-card">
      <div class="name">${esc(stName(m.station))}${isEN() ? "" : "站"}</div>
      <div class="date">${esc(m.date)}</div>
      <div class="row"><span>${tr("个人成绩")}</span><b>${m.n_results}</b></div>
      <div class="row"><span>${tr("运动员")}</span><b>${m.n_athletes}</b></div>
      <div class="row"><span>${tr("代表队")}</span><b>${m.n_teams}</b></div>
    </div>`).join("");

  $("#station-scale").innerHTML = table([
    { key: "station", label: tr("分站"), render: (r) => esc(stName(r.station)) },
    { key: "date", label: tr("日期") },
    { key: "n_results", label: tr("个人成绩"), num: true },
    { key: "n_athletes", label: tr("运动员"), num: true },
    { key: "n_teams", label: tr("代表队"), num: true },
  ], s.by_station);

  $("#station-events").innerHTML = table([
    { key: "distance", label: tr("距离(米)"), num: true },
    { key: "stroke", label: tr("泳姿"), render: (r) => esc(skName(r.stroke)) },
    { key: "n_entries", label: tr("出场人次"), num: true },
    { key: "n_athletes", label: tr("运动员数"), num: true },
  ], s.by_event);
}

/* ================= 团体总分 ================= */
$("#t-go").onclick = renderTeam;

function renderTeam() {
  const id = Number($("#t-meet").value);
  const items = DATA.extra.team_totals.filter((x) => x.mid === id);
  const groups = [["F", isEN() ? "Women's team totals" : "女子团体总分"],
                  ["M", isEN() ? "Men's team totals" : "男子团体总分"],
                  ["X", isEN() ? "Overall team totals" : "团体总分"]];
  $("#team-tables").innerHTML = groups.map(([g, title]) => {
    const list = items.filter((x) => x.g === g)
      .map((x) => ({ rank: x.rk, team: x.team, total: x.total }));
    return `<div><h3>${title}</h3><div class="table-wrap">${table([
      { key: "rank", label: tr("名次"), num: true, render: (r) => r.rank && r.rank <= 3 ? `<span class="rank-1">${r.rank}</span>` : esc(r.rank ?? "") },
      { key: "team", label: tr("代表队") },
      { key: "total", label: tr("总分"), num: true, render: (r) => r.total.toFixed(2) },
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
    { key: "meet_date", label: tr("日期") },
    { key: "station", label: tr("分站"), render: (r) => esc(stName(r.station)) },
    { key: "gender", label: tr("性别"), render: (r) => gName(r.gender) },
    { key: "age_group", label: tr("年龄组") },
    { key: "event_name", label: tr("项目"), render: (r) => esc(evNameFromCN(r.event_name)) },
    { key: "new_time", label: tr("新纪录"), num: true },
    { key: "old_time", label: tr("原纪录"), num: true, cls: "dim" },
    { key: "category", label: tr("类别") },
    { key: "creators", label: tr("创造者") },
    { key: "team", label: tr("代表队") },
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

// 假定你报名后就是最后一名：m = n+1 人里你排第 m，只有 m<=1/2/3 才分别有金/银/铜
function medalOddsOf(n) {
  const m = n + 1;
  return [m <= 1 ? 1 : 0, m <= 2 ? 1 : 0, m <= 3 ? 1 : 0];
}

function computeOdds(age, gender) {
  const O = DATA.odds;
  const stations = O.stations || [];
  const groups = [...new Set(O.cells.map((c) => c[2]))].filter((ag) => {
    const sp = ageSpan(ag);
    return sp && age >= sp[0] && age <= sp[1];
  });
  if (!groups.length) return { age, gender, groups: [], items: [], summary: {} };

  // 索引：站|年龄组|距离|泳姿 -> 人数
  const cnt = new Map();
  for (const [station, g, ag, dist, stroke, n] of O.cells) {
    if (g !== gender) continue;
    if (!groups.includes(ag)) continue;
    const key = `${station}|${ag}|${dist}|${stroke}`;
    cnt.set(key, (cnt.get(key) || 0) + n);
  }

  const items = [];
  for (const [g, dist, stroke] of O.catalog) {
    if (g !== gender) continue;
    // 潜水捞物只设到 45-49 岁组，更年长组不设该项
    if (stroke === "潜水捞物" && !groups.some((ag) => ageSpan(ag)[0] <= 49)) continue;
    const cells = stations.map(([station, date]) => {
      let n = 0;
      for (const ag of groups) n += cnt.get(`${station}|${ag}|${dist}|${stroke}`) || 0;
      const [pg, , pb] = medalOddsOf(n);
      return { station, date, n, p_gold: pg, p_bronze: pb };
    });
    const k = cells.length;
    const sum = (f) => cells.reduce((s, c) => s + f(c), 0) / k;
    const p_gold = sum((c) => c.p_gold);
    const p_silver = sum((c) => (c.n <= 1 ? 1 : 0));
    const p_bronze = sum((c) => (c.n <= 2 ? 1 : 0));
    items.push({
      gender, distance: dist, stroke,
      title: `${dist}米${stroke}`,
      is_fun: stroke === "潜水捞物",
      n_stations: k,
      n_zero: cells.filter((c) => c.n === 0).length,
      avg_field: Math.round(sum((c) => c.n) * 100) / 100,
      avg_entry: Math.round(sum((c) => c.n + 1) * 100) / 100,
      min_field: Math.min(...cells.map((c) => c.n)),
      max_field: Math.max(...cells.map((c) => c.n)),
      p_gold, p_silver, p_bronze,
      level: medalLevel(p_bronze),
      detail: cells,
    });
  }
  items.sort((a, b) => b.p_bronze - a.p_bronze || b.n_zero - a.n_zero || a.avg_field - b.avg_field);

  const all = items.flatMap((it) => it.detail.map((c) => c.n));
  const r2 = (x) => Math.round(x * 100) / 100;
  return {
    age, gender,
    groups: groups.map((ag) => ({ age_group: ag })),
    summary: {
      n_events: items.length,
      n_cells: all.length,
      n_empty: all.filter((n) => n === 0).length,
      n_zero_event: items.filter((it) => it.n_zero === it.n_stations).length,
      n_no_medal: items.filter((it) => it.p_bronze === 0).length,
      avg_field: all.length ? r2(all.reduce((a, b) => a + b, 0) / all.length) : 0,
      avg_entry: all.length ? r2(all.reduce((a, b) => a + b, 0) / all.length + 1) : 0,
    },
    items,
  };
}

function renderOdds(d) {
  const groups = [...new Set(d.groups.map((g) => g.age_group))];
  const gLabel = groups.length === 1 ? ageLabel(groups[0])
    : (isEN() ? `mixed (${groups.join(" / ")})` : `不统一（${groups.join(" / ")}）`);

  const cellsPer = d.summary.n_events ? d.summary.n_cells / d.summary.n_events : 0;
  const units = (n, uZh, uEn) => (isEN() ? `${n} ${uEn}${n === 1 ? "" : "s"}` : `${n} ${uZh}`);
  $("#odds-summary").innerHTML = [
    [tr("年龄组"), gLabel],
    [tr("固定项目数"), isEN()
      ? `${d.summary.n_events} events × ${cellsPer} stations = ${d.summary.n_cells} cells`
      : `${d.summary.n_events} 个 × ${cellsPer} 站 = ${d.summary.n_cells} 个格`],
    [tr("无人报名 · 报名即金牌"), units(d.summary.n_empty, "个格", "cell")],
    [tr("金牌必得（全站都 0 人）"), units(d.summary.n_zero_event, "个项目", "event")],
    [tr("一个牌都拿不到（全站都≥3 人）"), units(d.summary.n_no_medal, "个项目", "event")],
    [tr("各站现有报名平均"), units(d.summary.avg_field, "人", "swimmer")],
  ].map(([k, v]) => `
    <div class="pb-card"><div class="label">${esc(k)}</div><div class="value">${esc(v)}</div></div>`).join("");

  const rows = d.items.map((it, i) => ({
    ...it,
    no: i + 1,
    name: isEN()
      ? `${it.distance}m ${skName(it.stroke)}${it.is_fun ? " (fun)" : ""}`
      : `${it.title}${it.is_fun ? "（趣味）" : ""}`,
    range: it.min_field === it.max_field ? `${it.min_field}` : `${it.min_field}–${it.max_field}`,
    fieldTip: it.detail.map((x) => (isEN()
      ? `${stName(x.station)}: ${x.n} now → ${x.n + 1} with you; ${x.n === 0 ? "gold 100%" : x.n === 1 ? "silver (last)" : x.n === 2 ? "bronze (last)" : "no medal (last)"}`
      : `${x.station} 现有 ${x.n} 人 → 加你 ${x.n + 1} 人；${x.n === 0 ? "金牌 100%" : x.n === 1 ? "银牌（末位）" : x.n === 2 ? "铜牌（末位）" : "无奖牌（末位）"}`)).join(" · "),
  }));

  $("#odds-table").innerHTML = table([
    { key: "no", label: "#", num: true, cls: "dim" },
    { key: "name", label: tr("项目") },
    { key: "n_zero", label: tr("无人报名站"), num: true,
      render: (r) => `<span title="${esc(r.fieldTip)}" class="${r.n_zero ? "warn" : "dim"}">${r.n_zero}/${r.n_stations}</span>` },
    { key: "avg_field", label: tr("平均现有"), num: true },
    { key: "avg_entry", label: tr("平均含你"), num: true },
    { key: "range", label: tr("现有人数范围"), num: true },
    { key: "p_gold", label: tr("金牌"), cls: "num", render: (r) => pbar(r.p_gold) },
    { key: "p_silver", label: tr("银牌以上"), cls: "num", render: (r) => pbar(r.p_silver) },
    { key: "p_bronze", label: tr("铜牌以上"), cls: "num", render: (r) => pbar(r.p_bronze) },
    { key: "level", label: tr("结论"), render: (r) => `<span class="lv ${LEVEL_CLS[r.level] || ""}">${esc(tr(r.level))}</span>` },
  ], rows);
}

function loadOdds() {
  const age = Math.max(10, Math.min(99, parseInt($("#o-age").value || "40", 10)));
  const gender = $("#o-gender").value;
  const d = computeOdds(age, gender);
  if (!d.items.length) {
    $("#odds-summary").innerHTML = "";
    $("#odds-table").innerHTML = isEN()
      ? `<div class="empty">No age group for ${age} (this edition has 10 groups, 18–24 up to 65–67)</div>`
      : `<div class="empty">${age} 岁没有对应的年龄组（本届设 18–24 至 65–67 岁共 10 个组）</div>`;
    $("#o-hint").textContent = "";
    return;
  }
  const ags = [...new Set(d.groups.map((g) => g.age_group))].join(" / ");
  $("#o-hint").textContent = isEN() ? `Age ${age} → group ${ags}` : `${age} 岁 → ${ags} 岁组`;
  renderOdds(d);
}

/* ---------------- 语言切换 ---------------- */
function rerender() {
  applyI18n();
  if (!META) return;
  initMeta();              // 副标题与各下拉选项
  loadRanking();           // 项目排行始终重绘
  if ($("#station-cards").innerHTML) loadStation();
  if ($("#team-tables").innerHTML) renderTeam();
  if ($("#records-table").innerHTML) renderRecords();
  if ($("#odds-summary").innerHTML || $("#odds-table").innerHTML) loadOdds();
  if (lastQuery) doSearch(lastQuery);
  else if (lastName) showAthlete(lastName, lastBirth);
}

$("#lang-btn").onclick = () => {
  LANG.code = isEN() ? "zh" : "en";
  try { localStorage.setItem("swimlang", LANG.code); } catch (e) { /* 忽略 */ }
  rerender();
};

applyI18n();
boot();
