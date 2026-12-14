"""把成绩册 PDF 解析并写入 SQLite 数据库。

用法：
    python build_db.py                     # 解析上级目录所有 PDF -> data/swim.db
    python build_db.py --pdf-dir DIR       # 指定 PDF 目录
    python build_db.py --db PATH           # 指定数据库文件
"""
from __future__ import annotations

import argparse
import json
import sqlite3
import sys
from pathlib import Path

from parser import parse_meet, time_to_seconds

BASE = Path(__file__).resolve().parent
DEFAULT_PDF_DIR = BASE.parent.parent          # .../13_Sports/Swim
DEFAULT_DB = BASE.parent / "data" / "swim.db"


def build(pdf_dir: Path, db_path: Path) -> None:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    if db_path.exists():
        db_path.unlink()

    conn = sqlite3.connect(db_path)
    conn.executescript((BASE / "schema.sql").read_text(encoding="utf-8"))
    cur = conn.cursor()

    pdfs = sorted(pdf_dir.glob("*.pdf"))
    if not pdfs:
        sys.exit(f"未找到 PDF：{pdf_dir}")

    diag: list = []
    totals = {"meets": 0, "events": 0, "results": 0, "relay_teams": 0,
              "relay_legs": 0, "team_totals": 0, "records": 0}

    for pdf in pdfs:
        meet = parse_meet(pdf, diag)
        cur.execute(
            "INSERT INTO meets(station,date,series,meet_group,source_file)"
            " VALUES(?,?,?,?,?)",
            (meet.station, meet.date, meet.series, meet.group, meet.source_file),
        )
        meet_id = cur.lastrowid
        totals["meets"] += 1

        for ev in meet.events:
            cur.execute(
                "INSERT INTO events(meet_id,gender,age_group,distance,stroke,"
                "round,is_relay,leg_count,title) VALUES(?,?,?,?,?,?,?,?,?)",
                (meet_id, ev.gender, ev.age_group, ev.distance, ev.stroke,
                 ev.round, int(ev.is_relay), ev.leg_count, ev.raw_title),
            )
            event_id = cur.lastrowid
            totals["events"] += 1

            for r in ev.results:
                if ev.is_relay:
                    cur.execute(
                        "INSERT INTO relay_teams(event_id,meet_id,gender,age_group,"
                        "distance,stroke,rank,heat,lane,team,time_str,time_sec,"
                        "points,note) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                        (event_id, meet_id, ev.gender, ev.age_group, ev.distance,
                         ev.stroke, r.rank, r.heat, r.lane, r.team, r.time,
                         r.time_sec, r.points, r.note),
                    )
                    rt_id = cur.lastrowid
                    totals["relay_teams"] += 1
                    for leg in r.legs:
                        cur.execute(
                            "INSERT INTO relay_legs(relay_team_id,meet_id,leg_no,"
                            "name,birth_year,split_str,split_sec,cumulative_str)"
                            " VALUES(?,?,?,?,?,?,?,?)",
                            (rt_id, meet_id, leg.leg_no, leg.name,
                             leg.birth_year, leg.split,
                             time_to_seconds(leg.split), leg.cumulative),
                        )
                        totals["relay_legs"] += 1
                else:
                    cur.execute(
                        "INSERT INTO results(event_id,meet_id,gender,age_group,"
                        "distance,stroke,is_relay,rank,heat,lane,name,birth_year,"
                        "team,time_str,time_sec,points,note,splits)"
                        " VALUES(?,?,?,?,?,?,0,?,?,?,?,?,?,?,?,?,?,?)",
                        (event_id, meet_id, ev.gender, ev.age_group, ev.distance,
                         ev.stroke, r.rank, r.heat, r.lane, r.name, r.birth_year,
                         r.team, r.time, r.time_sec, r.points, r.note,
                         json.dumps(dict(zip([f"split_{i+1}" for i in range(len(r.splits))],
                                             r.splits)), ensure_ascii=False)),
                    )
                    totals["results"] += 1

        for t in meet.team_totals:
            cur.execute(
                "INSERT INTO team_totals(meet_id,gender,rank,team,total,subtotal)"
                " VALUES(?,?,?,?,?,?)",
                (meet_id, t["gender"], t["rank"], t["team"], t["total"],
                 t["subtotal"]),
            )
            totals["team_totals"] += 1

        for rec in meet.records:
            if "raw" in rec:
                cur.execute("INSERT INTO records(meet_id,raw) VALUES(?,?)",
                            (meet_id, rec["raw"]))
            else:
                cur.execute(
                    "INSERT INTO records(meet_id,gender,age_group,event_name,"
                    "round,new_time,new_sec,category,creators,team,rec_date,"
                    "old_time) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
                    (meet_id, rec["gender"], rec["age_group"], rec["event_name"],
                     rec["round"], rec["new_time"], rec["new_sec"],
                     rec["category"], rec["creator"], rec["team"],
                     rec["date"], rec["old_time"]),
                )
            totals["records"] += 1

        print(f"  {meet.station:3s} {meet.date}  项目{len(meet.events):3d} "
              f"成绩{sum(1 for e in meet.events if not e.is_relay for r in e.results):4d} "
              f"接力{sum(1 for e in meet.events if e.is_relay for r in e.results):3d}")

    conn.commit()

    # ---------- 站内回填：个别棒次行不印出生年（如沈阳/烟台浮标救生接力第 2 棒） ----------
    filled = 0
    for (meet_id,) in conn.execute("SELECT id FROM meets").fetchall():
        years: dict[str, set] = {}
        for tbl in ("results", "relay_legs"):
            for name, by in conn.execute(
                f"SELECT name, birth_year FROM {tbl}"
                " WHERE meet_id=? AND birth_year IS NOT NULL AND name IS NOT NULL",
                (meet_id,),
            ):
                years.setdefault(name, set()).add(by)
        for name, ys in years.items():
            if len(ys) != 1:
                continue
            cur.execute(
                "UPDATE relay_legs SET birth_year=?"
                " WHERE meet_id=? AND name=? AND birth_year IS NULL",
                (next(iter(ys)), meet_id, name),
            )
            filled += cur.rowcount
    conn.commit()
    if filled:
        print(f"棒次出生年站内回填: {filled} 条")

    # ---------- 校验 ----------
    print("\n入库统计：", totals)
    for tbl in ("meets", "events", "results", "relay_teams", "relay_legs",
                "team_totals", "records"):
        n = conn.execute(f"SELECT COUNT(*) FROM {tbl}").fetchone()[0]
        assert n == totals.get(tbl, n), f"{tbl} 计数不一致: {n} vs {totals.get(tbl)}"

    bad = conn.execute(
        "SELECT COUNT(*) FROM results WHERE name IS NULL OR name=''").fetchone()[0]
    no_time = conn.execute(
        "SELECT COUNT(*) FROM results WHERE time_sec IS NULL AND (note IS NULL OR note='')"
    ).fetchone()[0]
    print(f"无姓名记录: {bad}   有成绩缺失且无备注: {no_time}")
    print("未解析原始行:", len(diag))
    for d in diag[:10]:
        print("   ", d[0], d[1], d[2][:80])

    conn.close()


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--pdf-dir", default=str(DEFAULT_PDF_DIR))
    ap.add_argument("--db", default=str(DEFAULT_DB))
    a = ap.parse_args()
    build(Path(a.pdf_dir), Path(a.db))


if __name__ == "__main__":
    main()
