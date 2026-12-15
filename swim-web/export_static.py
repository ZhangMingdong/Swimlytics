"""把 swim.db 导出成纯静态 JSON + 静态页面，用于 GitHub Pages / Cloudflare Pages 等静态托管。

用法（在 swim-web 目录下）：
    python export_static.py                 # 读 ../swim-system/data/swim.db -> 写 site/
    python export_static.py --db PATH --out DIR

产物：
    site/index.html / app.js / styles.css   页面（与原系统同款界面）
    site/data/meta.json                     分站、筛选项、总量
    site/data/results.json                  个人成绩（全量，前端内存里查询）
    site/data/relays.json                   接力棒次（扁平化，含队成绩）
    site/data/extra.json                    团体总分、新创纪录、分站概览统计
"""
from __future__ import annotations

import argparse
import json
import sqlite3
from pathlib import Path

BASE = Path(__file__).resolve().parent
DEF_DB = BASE.parent / "swim-system" / "data" / "swim.db"
DEF_OUT = BASE / "site" / "data"

GENDER_CN = {"M": "男子", "F": "女子", "X": "男女"}


def dump(path: Path, obj) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(obj, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    print(f"  {path.name:14s} {path.stat().st_size/1024:8.1f} KB")


def export(db: Path, out: Path) -> None:
    if not db.exists():
        raise SystemExit(f"数据库不存在：{db}")
    conn = sqlite3.connect(db)
    conn.row_factory = sqlite3.Row
    q = lambda sql, p=(): [dict(r) for r in conn.execute(sql, p)]

    # ---------------------------------------------------------------- meta
    meets = q("""
        SELECT m.id, m.station, m.date, m.series,
               (SELECT COUNT(*) FROM events e WHERE e.meet_id = m.id) AS n_events,
               (SELECT COUNT(*) FROM results r WHERE r.meet_id = m.id AND r.is_relay = 0) AS n_results,
               (SELECT COUNT(*) FROM relay_teams t WHERE t.meet_id = m.id) AS n_relay,
               (SELECT COUNT(DISTINCT r.name) FROM results r WHERE r.meet_id = m.id) AS n_athletes
        FROM meets m ORDER BY m.date
    """)
    meta = {
        "meets": meets,
        "genders": [{"code": k, "label": v} for k, v in GENDER_CN.items()],
        "distances": [r["distance"] for r in q(
            "SELECT DISTINCT distance FROM results ORDER BY distance")],
        "strokes": [r["stroke"] for r in q(
            "SELECT stroke, COUNT(*) n FROM results GROUP BY stroke ORDER BY n DESC")],
        "age_groups": [r["age_group"] for r in q(
            "SELECT age_group, MIN(distance) FROM results GROUP BY age_group "
            "ORDER BY CAST(substr(age_group,1,instr(age_group,'-')-1) AS INT)")],
        "totals": {
            "meets": len(meets),
            "events": q("SELECT COUNT(*) n FROM events")[0]["n"],
            "results": q("SELECT COUNT(*) n FROM results WHERE is_relay=0")[0]["n"],
            "relay_teams": q("SELECT COUNT(*) n FROM relay_teams")[0]["n"],
            "relay_legs": q("SELECT COUNT(*) n FROM relay_legs")[0]["n"],
            "athletes": q("SELECT COUNT(DISTINCT name) n FROM results")[0]["n"],
            "teams": q("SELECT COUNT(DISTINCT team) n FROM results")[0]["n"],
        },
    }

    # ---------------------------------------------------------------- 个人成绩
    field = {r["event_id"]: r["n"] for r in q(
        "SELECT event_id, COUNT(*) n FROM results GROUP BY event_id")}
    results = []
    for r in q("""
        SELECT r.id, r.event_id, r.meet_id, m.station, m.date AS dt,
               r.gender, r.age_group, r.distance, r.stroke, r.rank,
               r.name, r.birth_year, r.team, r.time_str, r.time_sec,
               r.points, r.note, r.splits
        FROM v_results r JOIN meets m ON m.id = r.meet_id
        WHERE r.is_relay = 0
        ORDER BY m.date, r.distance, r.stroke
    """):
        results.append({
            "id": r["id"], "eid": r["event_id"], "mid": r["meet_id"],
            "stn": r["station"], "dt": r["dt"],
            "g": r["gender"], "ag": r["age_group"],
            "d": r["distance"], "s": r["stroke"],
            "rk": r["rank"], "nm": r["name"], "by": r["birth_year"],
            "team": r["team"], "tm": r["time_str"], "tc": r["time_sec"],
            "pt": r["points"], "nt": r["note"],
            "sp": json.loads(r["splits"]) if r["splits"] else None,
            "fz": field.get(r["event_id"]),
        })

    # ---------------------------------------------------------------- 接力棒次（扁平）
    legs = [{
        "nm": r["name"], "by": r["birth_year"], "no": r["leg_no"],
        "sp": r["split_str"], "cum": r["cumulative_str"],
        "team": r["team"], "rk": r["rank"], "ts": r["time_str"],
        "g": r["gender"], "ag": r["age_group"], "d": r["distance"],
        "s": r["stroke"], "dt": r["dt"], "stn": r["station"],
        "mid": r["meet_id"],
    } for r in q("""
        SELECT l.name, l.birth_year, l.leg_no, l.split_str, l.cumulative_str,
               t.team, t.rank, t.time_str, t.gender, t.age_group,
               t.distance, t.stroke, m.date AS dt, m.station, m.id AS meet_id
        FROM relay_legs l
        JOIN relay_teams t ON t.id = l.relay_team_id
        JOIN meets m ON m.id = l.meet_id
        ORDER BY m.date, l.leg_no
    """)]

    # ---------------------------------------------------------------- 团体 / 纪录 / 概览
    extra = {
        "team_totals": q("""
            SELECT t.meet_id AS mid, m.station AS stn, m.date AS dt, t.gender AS g,
                   t.rank AS rk, t.team, t.total
            FROM team_totals t JOIN meets m ON m.id = t.meet_id
            ORDER BY m.date,
              CASE t.gender WHEN 'F' THEN 1 WHEN 'M' THEN 2 ELSE 3 END,
              CASE WHEN t.rank IS NULL THEN 1 ELSE 0 END, t.rank, t.total DESC
        """),
        "records": q("""
            SELECT r.gender AS g, r.age_group AS ag, r.event_name AS ev,
                   r.new_time AS nt, r.old_time AS ot, r.category AS cat,
                   r.creators AS by_names, r.team, m.station AS stn,
                   m.date AS dt, m.id AS mid
            FROM records r JOIN meets m ON m.id = r.meet_id
            WHERE r.raw IS NULL
            ORDER BY m.date, r.category, r.gender
        """),
        "overview": {
            "by_station": q("""
                SELECT m.station, m.date, COUNT(r.id) n_results,
                       COUNT(DISTINCT r.name) n_athletes, COUNT(DISTINCT r.team) n_teams
                FROM meets m LEFT JOIN v_results r ON r.meet_id = m.id AND r.is_relay = 0
                GROUP BY m.id ORDER BY m.date
            """),
            "by_event": q("""
                SELECT distance, stroke, COUNT(*) n_entries, COUNT(DISTINCT name) n_athletes
                FROM v_results WHERE is_relay = 0
                GROUP BY distance, stroke ORDER BY distance, n_entries DESC
            """),
            "by_age": q("""
                SELECT age_group, COUNT(*) n FROM v_results WHERE is_relay = 0
                GROUP BY age_group
                ORDER BY CAST(substr(age_group,1,instr(age_group,'-')-1) AS INT)
            """),
            "top_teams": q("""
                SELECT team, COUNT(*) n FROM v_results WHERE is_relay = 0
                GROUP BY team ORDER BY n DESC LIMIT 15
            """),
        },
    }

    # ---------------------------------------------------------------- 拿牌概率底表
    # 每个项目在各站的「参赛规模」：个人按有效成绩人数、接力按报名队伍数。
    # 字段：[站, 日期, 性别, 距离, 泳姿, 年龄组, 规模, 是否接力, 棒数]
    ind = q("""
        SELECT m.station, m.date, e.gender, e.distance, e.stroke, e.age_group,
               SUM(CASE WHEN r.time_sec IS NOT NULL THEN 1 ELSE 0 END) AS n
        FROM events e
        JOIN results r ON r.event_id = e.id
        JOIN meets m ON m.id = e.meet_id
        WHERE e.is_relay = 0
        GROUP BY e.id
        ORDER BY m.date
    """)
    rel = q("""
        SELECT m.station, m.date, e.gender, e.distance, e.stroke, e.age_group,
               e.leg_count, COUNT(t.id) AS n
        FROM events e
        JOIN relay_teams t ON t.event_id = e.id
        JOIN meets m ON m.id = e.meet_id
        WHERE e.is_relay = 1
        GROUP BY e.id
        ORDER BY m.date
    """)
    odds = {
        "cells": (
            [[r["station"], r["date"], r["gender"], r["distance"], r["stroke"],
              r["age_group"], r["n"], 0, 1] for r in ind]
            + [[r["station"], r["date"], r["gender"], r["distance"], r["stroke"],
                r["age_group"], r["n"], 1, r["leg_count"]] for r in rel]
        )
    }

    print("导出：")
    dump(out / "meta.json", meta)
    dump(out / "results.json", results)
    dump(out / "relays.json", legs)
    dump(out / "extra.json", extra)
    dump(out / "odds.json", odds)
    total = sum(p.stat().st_size for p in out.glob("*.json"))
    print(f"合计 {total/1024/1024:.2f} MB（gzip 后约为其 1/4）")
    conn.close()


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", default=str(DEF_DB))
    ap.add_argument("--out", default=str(DEF_OUT))
    a = ap.parse_args()
    export(Path(a.db), Path(a.out))


if __name__ == "__main__":
    main()
