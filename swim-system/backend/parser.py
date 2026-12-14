"""PDF 成绩册解析器：把「全国游泳城市系列赛」成绩册 PDF 解析为结构化记录。

排版特点
--------
成绩册是等宽文本表格生成的 PDF（楷体/仿宋），各站次列宽与是否含「出生年」「R.T.」
列并不一致（例：延安/成都/合肥无出生年列，厦门多一列 R.T.），因此不依赖固定列坐标，
而是先把整行切成「空白分隔的片段」，再用字段类型语法（名次/组次/泳道为整数、
姓名含汉字、出生年为 4 位年份、成绩为 m:ss.xx、得分为 1 位小数、备注为 DSQ/NAR 等）
从两端向中间归约，逐字段还原。
"""
from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass, field
from pathlib import Path

import pymupdf

CJK_RE = re.compile(r"[\u4e00-\u9fff\u3400-\u4dbf]")
TIME_RE = re.compile(r"^\d{1,2}:\d{2}\.\d{2}$|^\d{1,3}\.\d{2}$")
POINTS_RE = re.compile(r"^\d{1,3}\.\d$|^\d{1,3}\.\d{2}$")
YEAR_RE = re.compile(r"^(?:19|20)\d{2}$")
NOTE_RE = re.compile(r"^(DSQ|DNF|DNS|NS|WD|SCR|犯规|弃权|未游|编排|测试)$|^[A-Z]{1,3}$")
GENDER_MAP = {"男子": "M", "女子": "F", "男女": "X"}


# ---------------------------------------------------------------- 文本工具
def dwidth(ch: str) -> int:
    return 2 if unicodedata.east_asian_width(ch) in ("W", "F") else 1


def field_spans(line: str) -> list[str]:
    """按连续非空格片段切分。"""
    out, cur = [], []
    for ch in line:
        if ch.isspace():
            if cur:
                out.append("".join(cur))
                cur = []
        else:
            cur.append(ch)
    if cur:
        out.append("".join(cur))
    return out


def time_to_seconds(t: str | None) -> float | None:
    if not t:
        return None
    t = t.strip()
    if not TIME_RE.match(t):
        return None
    if ":" in t:
        m, s = t.split(":")
        return round(int(m) * 60 + float(s), 2)
    return round(float(t), 2)


def _int(v: str) -> int | None:
    return int(v) if v.isdigit() else None


# ---------------------------------------------------------------- 数据模型
@dataclass
class Leg:
    leg_no: int
    name: str
    birth_year: int | None
    split: str | None
    cumulative: str | None


@dataclass
class Result:
    rank: int | None
    rank_text: str
    heat: int | None
    lane: int | None
    name: str | None
    birth_year: int | None
    team: str | None
    splits: list[str]
    time: str | None
    time_sec: float | None
    points: float | None
    note: str | None
    legs: list[Leg] = field(default_factory=list)


@dataclass
class Event:
    gender: str
    age_group: str
    distance: int
    stroke: str
    round: str
    is_relay: bool
    leg_count: int
    raw_title: str
    results: list[Result] = field(default_factory=list)

    @property
    def code(self) -> str:
        return f"{self.gender}|{self.age_group}|{self.distance}|{self.stroke}|{self.round}"

    @property
    def name(self) -> str:
        g = {"M": "男子", "F": "女子", "X": "男女"}[self.gender]
        return f"{g}{self.age_group}岁组{self.distance}米{self.stroke}"


@dataclass
class Meet:
    station: str
    date: str
    series: str
    group: str
    source_file: str
    events: list[Event] = field(default_factory=list)
    team_totals: list[dict] = field(default_factory=list)
    records: list[dict] = field(default_factory=list)


# ---------------------------------------------------------------- 标题
TITLE_RE = re.compile(
    r"^(?P<gender>男子|女子|男女)\s*(?P<age>\d+-\d+)\s*岁组\s*"
    r"(?P<legs>\d+[Xx×])?(?P<dist>\d+)\s*米\s*(?P<stroke>[^决预]*?)\s*"
    r"(?P<round>决赛|预赛|半决赛)\s*成绩\s*$"
)


def parse_title(line: str) -> dict | None:
    s = re.sub(r"\s+", " ", line.strip().replace("\u3000", " "))
    m = TITLE_RE.match(s)
    if not m:
        return None
    stroke_raw = m.group("stroke").replace(" ", "")
    is_relay = "接力" in stroke_raw
    stroke = stroke_raw
    for suffix in ("接力", "浮标救生"):
        stroke = stroke.replace(suffix, "")
    legs = m.group("legs")
    leg_count = int(re.sub(r"\D", "", legs)) if legs else (4 if is_relay else 0)
    return {
        "gender": GENDER_MAP[m.group("gender")],
        "age_group": m.group("age"),
        "distance": int(m.group("dist")),
        "stroke": stroke or stroke_raw,
        "round": m.group("round"),
        "is_relay": is_relay,
        "leg_count": leg_count,
        "raw_title": s,
    }


# ---------------------------------------------------------------- 行解析
LEGEND_RE = re.compile(r"^(DNS|DNF|DSQ|CCL|SLO)\s*[：:]")
JUNK_NUM_RE = re.compile(r"^-?\d+(\.\d+)?$")


def _reduce_right(toks: list[str], max_splits: int = 5):
    """从右端剥掉 备注 / 总得分 / 成绩 / 分段，返回左侧剩余 token。

    max_splits 用于剔除个别分站多印的 R.T.（反应时）列——它位于分段列左侧，
    数量超出时从左侧丢弃。
    """
    i = len(toks) - 1
    notes: list[str] = []
    while i >= 0 and NOTE_RE.match(toks[i]) and not JUNK_NUM_RE.match(toks[i]):
        notes.insert(0, toks[i])
        i -= 1
    points = None
    if i >= 0 and POINTS_RE.match(toks[i]) and not TIME_RE.match(toks[i]):
        points = float(toks[i])
        i -= 1
    tm = None
    if i >= 0 and TIME_RE.match(toks[i]):
        tm = toks[i]
        i -= 1
    splits: list[str] = []
    while i >= 0 and TIME_RE.match(toks[i]) and len(splits) < 5:
        splits.insert(0, toks[i])
        i -= 1
    if len(splits) > max_splits:
        splits = splits[len(splits) - max_splits:]
    # 丢弃名称前的无意义数值（如厦门站的 R.T. 反应时、异常负数）
    while i >= 0 and JUNK_NUM_RE.match(toks[i]):
        i -= 1
    return toks[:i + 1], points, tm, splits, notes


def _split_lead(middle: list[str]):
    """左侧 token -> (名次, 组次, 泳道, 其余 token)。"""
    ints: list[str] = []
    while middle and middle[0].isdigit() and len(ints) < 3:
        ints.append(middle[0])
        middle = middle[1:]
    rank = int(ints[0]) if len(ints) == 3 else (int(ints[0]) if len(ints) == 1 else None)
    heat = int(ints[1]) if len(ints) >= 2 else None
    lane = int(ints[2]) if len(ints) == 3 else (int(ints[1]) if len(ints) == 2 else None)
    return rank, heat, lane, ints, middle


def parse_individual_row(toks: list[str], max_splits: int = 4) -> dict | None:
    """个人项目成绩行 -> 字段字典；无法归约则返回 None。"""
    if not toks:
        return None
    middle, points, tm, splits, notes = _reduce_right(toks, max_splits)
    rank, heat, lane, ints, rest = _split_lead(middle)
    if not rest:
        return None
    name = rest[0]
    if not CJK_RE.search(name):
        return None
    birth = None
    team_parts = []
    for tok in rest[1:]:
        if birth is None and YEAR_RE.match(tok):
            birth = int(tok)
        else:
            team_parts.append(tok)
    team = " ".join(team_parts) or None
    return dict(rank=rank, rank_text=ints[0] if ints else "", heat=heat,
                lane=lane, name=name, birth_year=birth, team=team,
                splits=splits, time=tm, time_sec=time_to_seconds(tm),
                points=points, note=" ".join(notes) or None)


def parse_relay_entry(toks: list[str], max_splits: int = 4) -> dict | None:
    """接力队成绩行（名次 组次 泳道 代表队 成绩 得分）。"""
    if not toks:
        return None
    middle, points, tm, splits, notes = _reduce_right(toks, max_splits)
    rank, heat, lane, ints, rest = _split_lead(middle)
    if not rest:
        return None
    team = " ".join(rest)
    if not CJK_RE.search(team):
        return None
    return dict(rank=rank, rank_text=ints[0] if ints else "", heat=heat,
                lane=lane, name=None, birth_year=None, team=team,
                splits=splits, time=tm, time_sec=time_to_seconds(tm),
                points=points, note=" ".join(notes) or None)


def parse_relay_leg(toks: list[str]) -> dict | None:
    """接力棒次行（姓名 出生年 [R.T.] 本棒成绩 累计成绩）。"""
    if not toks:
        return None
    toks = list(toks)
    # 先摘出出生年：棒次行以「姓名 出生年」结尾，_reduce_right 会把行尾 4 位数字当杂项吃掉
    birth = None
    for k in range(len(toks) - 1, -1, -1):
        if YEAR_RE.match(toks[k]):
            birth = int(toks[k])
            del toks[k]
            break
    middle, _points, tm, splits, _notes = _reduce_right(toks, max_splits=1)
    if not middle:
        return None
    name = middle[-1]
    if not CJK_RE.search(name):
        return None
    return dict(name=name, birth_year=birth,
                split=splits[0] if splits else None,
                cumulative=tm)


# ---------------------------------------------------------------- 主流程
def is_separator(line: str) -> bool:
    s = line.strip()
    return bool(s) and set(s) <= set("=-+ ")


RECORD_RE = re.compile(
    r"^(?P<grp>男女|男子|女子)(?P<age>\d+-\d+)\s*岁组\s*(?P<event>.+?)\s*"
    r"(?P<round>决赛|预赛|半决赛)\s+(?P<new>[0-9:.]+\d)\s+(?P<cat>[A-Z]{3})\s+"
    r"(?P<creator>\S+)\s+(?P<team>\S+)\s+(?P<date>\d{4}-\d{1,2}-\d{1,2})\s+"
    r"(?P<old>[0-9:.]+\d)\s*$"
)


def parse_record_row(line: str) -> dict | None:
    """解析「新创纪录」表的一行。"""
    s = re.sub(r"\s+", " ", line.strip())
    m = RECORD_RE.match(s)
    if not m:
        return None
    d = m.group("date").split("-")
    return {
        "gender": GENDER_MAP[m.group("grp")],
        "age_group": m.group("age"),
        "event_name": m.group("event").replace(" ", ""),
        "round": m.group("round"),
        "new_time": m.group("new"),
        "new_sec": time_to_seconds(m.group("new")),
        "category": m.group("cat"),
        "creators": [m.group("creator")],
        "creator": m.group("creator"),
        "team": m.group("team"),
        "date": f"{d[0]}-{int(d[1]):02d}-{int(d[2]):02d}",
        "old_time": m.group("old"),
    }


def meet_meta(fname: str) -> dict:
    m = re.search(r"[（(]成(\d{2})(\d{2})", fname)
    date = f"2026-{m.group(1)}-{m.group(2)}" if m else ""
    ms = re.search(r"[（(]([^（()）]+?)站", fname)
    mr = re.search(r"(20\d{2}年第[一二三四五六七八九十]+届全国游泳城市系列赛)", fname)
    return {
        "station": ms.group(1) if ms else fname,
        "date": date,
        "series": mr.group(1) if mr else "",
        "group": "成人组" if "成人组" in fname else "",
    }


def parse_meet(path: Path, diagnostics: list | None = None) -> Meet:
    meet = Meet(source_file=path.name, **meet_meta(path.stem))
    diag = diagnostics if diagnostics is not None else []

    doc = pymupdf.open(str(path))
    lines: list[str] = []
    for page in doc:
        for raw in page.get_text().splitlines():
            s = raw.rstrip()
            st = s.strip()
            if not st:
                continue
            if "成绩册" in s:
                continue
            if re.fullmatch(r"\d+\s*/\s*\d+", st):
                continue
            lines.append(s)
    doc.close()

    mode = None
    cur: Event | None = None
    pending_relay: Result | None = None
    leg_no = 0

    for line in lines:
        title = parse_title(line)
        if title:
            cur = Event(**title)
            meet.events.append(cur)
            pending_relay, leg_no = None, 0
            continue

        flat = re.sub(r"\s+", "", line)

        if flat in ("女子团体总分", "男子团体总分", "团体总分",
                    "女子团体总分成绩", "男子团体总分成绩", "团体总分成绩"):
            mode = "team_" + {"女子": "F", "男子": "M"}.get(flat[:2], "X")
            cur = None
            continue
        if flat.startswith("新创纪录"):
            # 表头行形如「新创纪录」；汇总块的「新创纪录 总计 4 5 5」不是表头
            mode, cur = ("footer" if "总计" in flat else "records"), None
            continue
        if flat.startswith("汇总") or re.match(r"^[A-Z]{3}[：:]", flat):
            mode = "footer"
            continue
        if LEGEND_RE.match(flat) or ("：" in line and "弃权" in line) \
                or ("：" in line and "未游全程" in line):
            continue
        if "名次" in line and ("姓名" in line or "代表队" in line):
            continue

        if cur is not None:
            if is_separator(line):
                continue
            toks = [t for t in field_spans(line)
                    if not re.fullmatch(r"[.:]+", t)]
            if not toks:
                continue
            if len(toks) == 1 and JUNK_NUM_RE.match(toks[0]):
                continue

            if cur.is_relay:
                first = toks[0]
                is_entry = (first.isdigit() and len(toks) >= 3
                            and any(CJK_RE.search(t) for t in toks))
                if is_entry:
                    rec = parse_relay_entry(toks, max(cur.leg_count, 1))
                    if rec is None:
                        diag.append((meet.station, "relay-entry", line))
                        continue
                    cur.results.append(Result(**rec))
                    pending_relay, leg_no = cur.results[-1], 0
                elif CJK_RE.search(first):
                    leg = parse_relay_leg(toks)
                    if leg is None:
                        # 宽松兜底：至少保住姓名/出生年（个别棒次成绩列有异常字符）
                        birth = next((int(t) for t in toks if YEAR_RE.match(t)), None)
                        leg = dict(name=first, birth_year=birth, split=None,
                                   cumulative=None)
                        diag.append((meet.station, "relay-leg-lenient", line))
                    if pending_relay is None:
                        diag.append((meet.station, "relay-leg-orphan", line))
                        continue
                    leg_no += 1
                    cur.results[-1].legs.append(Leg(leg_no=leg_no, **leg))
                    pending_relay = cur.results[-1]
                else:
                    diag.append((meet.station, "relay-unknown", line))
                continue

            rec = parse_individual_row(toks, max(cur.distance // 50, 1))
            if rec is None:
                diag.append((meet.station, "individual", line))
                continue
            cur.results.append(Result(**rec))
            continue

        if mode and mode.startswith("team_"):
            if is_separator(line):
                continue
            if not CJK_RE.search(line):
                continue
            toks = [t for t in field_spans(line) if not re.fullmatch(r"[.:]+", t)]
            if not toks:
                continue
            i = 1 if toks[0].isdigit() else 0
            rank = int(toks[0]) if toks[0].isdigit() else None
            j = None
            for k in range(i, len(toks)):
                if re.fullmatch(r"\d+\.\d{1,2}", toks[k]):
                    j = k
                    break
            if j is None or j == i:
                continue
            team = " ".join(toks[i:j])
            subtotal = None
            if j + 1 < len(toks) and re.fullmatch(r"\d+\.\d{1,2}", toks[j + 1]):
                subtotal = float(toks[j + 1])
            meet.team_totals.append({
                "gender": mode.split("_")[-1], "rank": rank, "team": team,
                "total": float(toks[j]), "subtotal": subtotal,
            })
            continue

        if mode == "records":
            if is_separator(line) or "性别组别" in line:
                continue
            rec = parse_record_row(line)
            if rec:
                meet.records.append(rec)
            elif meet.records and "creators" in meet.records[-1] \
                    and re.fullmatch(r"[\u4e00-\u9fff·]{2,4}", flat) \
                    and not any(k in flat for k in ("男子", "女子", "男女", "汇总")):
                # 接力纪录的队员续行，挂到上一条纪录
                meet.records[-1]["creators"].append(flat)
                meet.records[-1]["creator"] = "、".join(meet.records[-1]["creators"])
            elif re.fullmatch(r"(总计|男子|女子|男女)[\d\s]*", flat):
                # 汇总块的统计续行，直接丢弃
                continue
            else:
                meet.records.append({"raw": re.sub(r"\s+", " ", line.strip())})
            continue

    return meet


if __name__ == "__main__":
    import sys
    diag: list = []
    for p in [Path(a) for a in sys.argv[1:]]:
        mt = parse_meet(p, diag)
        total = sum(len(e.results) for e in mt.events)
        legs = sum(len(r.legs) for e in mt.events for r in e.results)
        print(f"{mt.station:4s} 项目={len(mt.events):3d} 成绩行={total:5d} "
              f"棒次={legs:4d} 团体行={len(mt.team_totals):3d} "
              f"纪录={len(mt.records):3d}")
    print(f"\n未解析行数: {len(diag)}")
    for d in diag[:15]:
        print("  ", d[0], d[1], repr(d[2][:110]))
