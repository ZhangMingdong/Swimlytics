"""全国游泳城市系列赛成绩查询与分析系统 —— 后端 API。

启动：python app.py            (或 uvicorn app:app --port 8000)
访问：http://127.0.0.1:8000
"""
from __future__ import annotations

import json
import sqlite3
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

BASE = Path(__file__).resolve().parent
DB_PATH = BASE.parent / "data" / "swim.db"
FRONTEND = BASE.parent / "frontend"

GENDER_CN = {"M": "男子", "F": "女子", "X": "男女"}

app = FastAPI(title="全国游泳城市系列赛成绩查询与分析", version="1.0")


def conn() -> sqlite3.Connection:
    c = sqlite3.connect(DB_PATH)
    c.row_factory = sqlite3.Row
    return c


def rows(sql: str, params: tuple = ()) -> list[dict]:
    with conn() as c:
        return [dict(r) for r in c.execute(sql, params)]


def row(sql: str, params: tuple = ()) -> dict | None:
    with conn() as c:
        r = c.execute(sql, params).fetchone()
        return dict(r) if r else None


def fmt_time(sec: float | None) -> str:
    if sec is None:
        return ""
    if sec >= 60:
        m = int(sec // 60)
        return f"{m}:{sec - m * 60:05.2f}"
    return f"{sec:.2f}"


# ------------------------------------------------------------------ 基础数据
@app.get("/api/meta")
def meta() -> dict:
    meets = rows("""
        SELECT m.id, m.station, m.date, m.series,
               (SELECT COUNT(*) FROM events e WHERE e.meet_id = m.id) AS n_events,
               (SELECT COUNT(*) FROM results r WHERE r.meet_id = m.id AND r.is_relay = 0) AS n_results,
               (SELECT COUNT(*) FROM relay_teams t WHERE t.meet_id = m.id) AS n_relay,
               (SELECT COUNT(DISTINCT r.name) FROM results r WHERE r.meet_id = m.id) AS n_athletes
        FROM meets m ORDER BY m.date
    """)
    return {
        "meets": meets,
        "genders": [{"code": k, "label": v} for k, v in GENDER_CN.items()],
        "distances": [r["distance"] for r in rows(
            "SELECT DISTINCT distance FROM results ORDER BY distance")],
        "strokes": [r["stroke"] for r in rows(
            "SELECT stroke, COUNT(*) n FROM results GROUP BY stroke ORDER BY n DESC")],
        "age_groups": [r["age_group"] for r in rows(
            "SELECT age_group, MIN(distance) FROM results GROUP BY age_group "
            "ORDER BY CAST(substr(age_group,1,instr(age_group,'-')-1) AS INT)")],
        "totals": {
            "meets": len(meets),
            "events": row("SELECT COUNT(*) n FROM events")["n"],
            "results": row("SELECT COUNT(*) n FROM results WHERE is_relay=0")["n"],
            "relay_teams": row("SELECT COUNT(*) n FROM relay_teams")["n"],
            "relay_legs": row("SELECT COUNT(*) n FROM relay_legs")["n"],
            "athletes": row("SELECT COUNT(DISTINCT name) n FROM results")["n"],
            "teams": row("SELECT COUNT(DISTINCT team) n FROM results")["n"],
        },
    }


# ------------------------------------------------------------------ 运动员
@app.get("/api/athletes/search")
def search_athletes(q: str = Query("", description="姓名或姓名片段"),
                    limit: int = 30) -> dict:
    q = q.strip()
    if not q:
        return {"items": []}
    items = rows("""
        SELECT name,
               COUNT(*) AS n_results,
               COUNT(DISTINCT meet_id) AS n_meets,
               MIN(meet_date) AS first_date, MAX(meet_date) AS last_date,
               GROUP_CONCAT(DISTINCT birth_year) AS birth_years,
               GROUP_CONCAT(DISTINCT team) AS teams,
               GROUP_CONCAT(DISTINCT age_group) AS age_groups
        FROM v_results
        WHERE name LIKE ?
        GROUP BY name
        ORDER BY (name = ?) DESC, n_meets DESC, n_results DESC
        LIMIT ?
    """, (f"%{q}%", q, limit))
    relay = rows("""
        SELECT l.name, COUNT(*) n_legs, GROUP_CONCAT(DISTINCT t.team) teams2
        FROM relay_legs l JOIN relay_teams t ON t.id = l.relay_team_id
        WHERE l.name LIKE ? GROUP BY l.name
    """, (f"%{q}%",))
    relay_map = {r["name"]: r for r in relay}
    for it in items:
        it["birth_years"] = [int(x) for x in (it["birth_years"] or "").split(",") if x]
        r = relay_map.get(it["name"])
        it["n_relay_legs"] = r["n_legs"] if r else 0
    return {"items": items}


@app.get("/api/athletes/{name}")
def athlete_detail(name: str, birth_year: int | None = None) -> dict:
    where = "name = ?" + (" AND birth_year = ?" if birth_year else "")
    params: tuple = (name, birth_year) if birth_year else (name,)
    res = rows(f"""
        SELECT id, station, meet_date, meet_id, gender, age_group, distance,
               stroke, team, birth_year, rank, heat, lane, time_str, time_sec,
               points, note, splits, event_id
        FROM v_results
        WHERE is_relay = 0 AND {where}
        ORDER BY meet_date, distance, stroke
    """, params)
    if not res:
        raise HTTPException(404, f"未找到运动员：{name}")

    legs = rows("""
        SELECT l.id, l.name, l.birth_year, l.leg_no, l.split_str, l.split_sec,
               l.cumulative_str, t.team, t.rank, t.time_str, t.time_sec,
               t.gender, t.age_group, t.distance, t.stroke,
               m.station, m.date AS meet_date
        FROM relay_legs l
        JOIN relay_teams t ON t.id = l.relay_team_id
        JOIN meets m ON m.id = l.meet_id
        WHERE l.name = ?
        ORDER BY m.date
    """, (name,))

    # 各项目个人最好成绩
    pbs = rows(f"""
        SELECT gender, distance, stroke, MIN(time_sec) AS best_sec,
               COUNT(*) AS n
        FROM v_results WHERE is_relay = 0 AND time_sec IS NOT NULL AND {where}
        GROUP BY gender, distance, stroke
        ORDER BY distance, stroke
    """, params)
    for p in pbs:
        p["best_str"] = fmt_time(p["best_sec"])
        p["label"] = f"{GENDER_CN[p['gender']]}{p['distance']}米{p['stroke']}"

    # 按项目的时间序列（用于趋势图）
    series: dict[str, list] = {}
    for r in res:
        if r["time_sec"] is None:
            continue
        key = f"{GENDER_CN[r['gender']]}{r['distance']}米{r['stroke']}"
        series.setdefault(key, []).append({
            "date": r["meet_date"], "station": r["station"],
            "time_sec": r["time_sec"], "time_str": r["time_str"],
            "rank": r["rank"], "points": r["points"],
        })

    # 每个成绩在该项目内的百分位（同场同项目排名）
    for r in res:
        if r["rank"] and r["event_id"]:
            r["field_size"] = row(
                "SELECT COUNT(*) n FROM results WHERE event_id = ?",
                (r["event_id"],))["n"]
    teams = sorted({r["team"] for r in res if r["team"]})
    return {
        "name": name,
        "birth_years": sorted({r["birth_year"] for r in res if r["birth_year"]}),
        "teams": teams,
        "age_groups": sorted({r["age_group"] for r in res}),
        "n_meets": len({r["meet_id"] for r in res}),
        "results": res,
        "relay_legs": legs,
        "pbs": pbs,
        "series": series,
    }


# ------------------------------------------------------------------ 项目与成绩
@app.get("/api/events")
def list_events(meet_id: int | None = None, gender: str | None = None,
                distance: int | None = None, stroke: str | None = None,
                age_group: str | None = None, relay: int | None = None) -> dict:
    sql = ["SELECT e.*, m.station, m.date FROM events e JOIN meets m ON m.id = e.meet_id WHERE 1=1"]
    p: list[Any] = []
    if meet_id:
        sql.append("AND e.meet_id = ?"); p.append(meet_id)
    if gender:
        sql.append("AND e.gender = ?"); p.append(gender)
    if distance:
        sql.append("AND e.distance = ?"); p.append(distance)
    if stroke:
        sql.append("AND e.stroke = ?"); p.append(stroke)
    if age_group:
        sql.append("AND e.age_group = ?"); p.append(age_group)
    if relay is not None:
        sql.append("AND e.is_relay = ?"); p.append(relay)
    sql.append("ORDER BY m.date, e.gender, CAST(substr(e.age_group,1,instr(e.age_group,'-')-1) AS INT), e.distance")
    return {"items": rows(" ".join(sql), tuple(p))}


@app.get("/api/events/{event_id}")
def event_results(event_id: int) -> dict:
    ev = row("""
        SELECT e.*, m.station, m.date FROM events e JOIN meets m ON m.id = e.meet_id
        WHERE e.id = ?
    """, (event_id,))
    if not ev:
        raise HTTPException(404, "项目不存在")
    if ev["is_relay"]:
        items = rows("""
            SELECT id, team, rank, heat, lane, time_str, time_sec, points, note
            FROM relay_teams WHERE event_id = ? ORDER BY rank IS NULL, rank
        """, (event_id,))
        for it in items:
            it["legs"] = rows("""
                SELECT leg_no, name, birth_year, split_str, cumulative_str
                FROM relay_legs WHERE relay_team_id = ? ORDER BY leg_no
            """, (it["id"],))
        return {"event": ev, "relay": True, "items": items}
    items = rows("""
        SELECT id, name, birth_year, team, rank, heat, lane, time_str, time_sec,
               points, note, splits
        FROM results WHERE event_id = ? ORDER BY rank IS NULL, rank
    """, (event_id,))
    return {"event": ev, "relay": False, "items": items}


@app.get("/api/rankings")
def rankings(gender: str | None = None, distance: int | None = None,
             stroke: str | None = None, age_group: str | None = None,
             limit: int = 30) -> dict:
    """跨站最好成绩排行（每人每站最好成绩再取个人最好）。"""
    sql = ["""SELECT name, birth_year, team, MIN(time_sec) AS best_sec
              FROM v_results WHERE time_sec IS NOT NULL AND is_relay = 0"""]
    p: list[Any] = []
    for col, val in (("gender", gender), ("distance", distance),
                     ("stroke", stroke), ("age_group", age_group)):
        if val is not None:
            sql.append(f"AND {col} = ?"); p.append(val)
    sql.append("GROUP BY name, birth_year ORDER BY best_sec LIMIT ?")
    p.append(limit)
    items = rows(" ".join(sql), tuple(p))
    for i, it in enumerate(items, 1):
        it["rank"] = i
        it["best_str"] = fmt_time(it["best_sec"])
        it["stations"] = row("""
            SELECT GROUP_CONCAT(station, '、') s FROM (
              SELECT DISTINCT station FROM v_results
              WHERE name = ? AND distance = ? AND stroke = ?
                AND time_sec IS NOT NULL AND is_relay = 0
              ORDER BY meet_date)
        """, (it["name"], distance, stroke))["s"] if distance and stroke else ""
    return {"items": items}


@app.get("/api/rankings/by-event")
def rankings_by_event(distance: int, stroke: str, gender: str | None = None,
                      age_group: str | None = None, limit: int = 20) -> dict:
    """同一项目在各站的最好成绩（用于跨站对比）。"""
    sql = ["""SELECT age_group, gender, name, team, time_str,
                     time_sec, rank, station, meet_date AS date
              FROM v_results
              WHERE distance = ? AND stroke = ? AND is_relay = 0"""
           ]
    p: list[Any] = [distance, stroke]
    if gender:
        sql.append("AND gender = ?"); p.append(gender)
    if age_group:
        sql.append("AND age_group = ?"); p.append(age_group)
    sql.append("AND time_sec IS NOT NULL AND rank IS NOT NULL")
    sql.append("ORDER BY age_group, rank, time_sec")
    out = rows(" ".join(sql), tuple(p))
    return {"items": out[:4000]}


# ------------------------------------------------------------------ 团体
@app.get("/api/teams")
def teams(meet_id: int | None = None) -> dict:
    sql = """SELECT team, COUNT(*) n_results, COUNT(DISTINCT name) n_athletes,
                    COUNT(DISTINCT meet_id) n_meets
             FROM v_results WHERE team IS NOT NULL AND is_relay = 0"""
    p: tuple = ()
    if meet_id:
        sql += " AND meet_id = ?"
        p = (meet_id,)
    sql += " GROUP BY team ORDER BY n_results DESC"
    return {"items": rows(sql, p)}


@app.get("/api/teams/{team:path}")
def team_detail(team: str) -> dict:
    res = rows("""
        SELECT name, birth_year, gender, age_group, distance, stroke,
               time_str, time_sec, rank, points, station, meet_date
        FROM v_results WHERE team = ? AND is_relay = 0
        ORDER BY meet_date, name
    """, (team,))
    totals = rows("""
        SELECT m.station, m.date, t.gender, t.rank, t.total
        FROM team_totals t JOIN meets m ON m.id = t.meet_id
        WHERE t.team = ? ORDER BY m.date
    """, (team,))
    return {"team": team, "results": res, "team_totals": totals}


@app.get("/api/team-totals")
def team_totals(meet_id: int | None = None, gender: str | None = None) -> dict:
    sql = """SELECT t.*, m.station, m.date FROM team_totals t
             JOIN meets m ON m.id = t.meet_id WHERE 1=1"""
    p: list[Any] = []
    if meet_id:
        sql += " AND t.meet_id = ?"; p.append(meet_id)
    if gender:
        sql += " AND t.gender = ?"; p.append(gender)
    sql += (" ORDER BY m.date, CASE t.gender WHEN 'F' THEN 1 WHEN 'M' THEN 2 ELSE 3 END,"
            " CASE WHEN t.rank IS NULL THEN 1 ELSE 0 END, t.rank, t.total DESC")
    return {"items": rows(sql, tuple(p))}


# ------------------------------------------------------------------ 纪录与统计
@app.get("/api/records")
def records(meet_id: int | None = None) -> dict:
    sql = """SELECT r.*, m.station, m.date AS meet_date FROM records r
             JOIN meets m ON m.id = r.meet_id WHERE r.raw IS NULL"""
    p: list[Any] = []
    if meet_id:
        sql += " AND r.meet_id = ?"; p.append(meet_id)
    sql += " ORDER BY m.date, r.category, r.gender"
    return {"items": rows(sql, tuple(p))}


@app.get("/api/stats/overview")
def stats_overview() -> dict:
    by_station = rows("""
        SELECT m.station, m.date, COUNT(r.id) n_results,
               COUNT(DISTINCT r.name) n_athletes, COUNT(DISTINCT r.team) n_teams
        FROM meets m LEFT JOIN v_results r ON r.meet_id = m.id AND r.is_relay = 0
        GROUP BY m.id ORDER BY m.date
    """)
    by_event = rows("""
        SELECT distance, stroke, COUNT(*) n_entries, COUNT(DISTINCT name) n_athletes
        FROM v_results WHERE is_relay = 0
        GROUP BY distance, stroke ORDER BY distance, n_entries DESC
    """)
    by_age = rows("""
        SELECT age_group, COUNT(*) n FROM v_results WHERE is_relay = 0
        GROUP BY age_group
        ORDER BY CAST(substr(age_group,1,instr(age_group,'-')-1) AS INT)
    """)
    top_teams = rows("""
        SELECT team, COUNT(*) n FROM v_results WHERE is_relay = 0
        GROUP BY team ORDER BY n DESC LIMIT 15
    """)
    return {"by_station": by_station, "by_event": by_event,
            "by_age": by_age, "top_teams": top_teams}


# ------------------------------------------------------------------ 前端
@app.get("/")
def index() -> FileResponse:
    return FileResponse(FRONTEND / "index.html")


app.mount("/static", StaticFiles(directory=FRONTEND), name="static")


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=8000)
