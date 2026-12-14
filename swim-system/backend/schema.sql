PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

DROP TABLE IF EXISTS relay_legs;
DROP TABLE IF EXISTS results;
DROP TABLE IF EXISTS relay_teams;
DROP TABLE IF EXISTS events;
DROP TABLE IF EXISTS team_totals;
DROP TABLE IF EXISTS records;
DROP TABLE IF EXISTS meets;

CREATE TABLE meets (
    id            INTEGER PRIMARY KEY,
    station       TEXT NOT NULL,
    date          TEXT NOT NULL,
    series        TEXT,
    meet_group    TEXT,
    source_file   TEXT
);

CREATE TABLE events (
    id            INTEGER PRIMARY KEY,
    meet_id       INTEGER NOT NULL REFERENCES meets(id),
    gender        TEXT NOT NULL,          -- M / F / X(男女)
    age_group     TEXT NOT NULL,
    distance      INTEGER NOT NULL,
    stroke        TEXT NOT NULL,
    round         TEXT NOT NULL,
    is_relay      INTEGER NOT NULL DEFAULT 0,
    leg_count     INTEGER NOT NULL DEFAULT 0,
    title         TEXT NOT NULL
);

-- 个人项目成绩
CREATE TABLE results (
    id            INTEGER PRIMARY KEY,
    event_id      INTEGER NOT NULL REFERENCES events(id),
    meet_id       INTEGER NOT NULL REFERENCES meets(id),
    gender        TEXT NOT NULL,
    age_group     TEXT NOT NULL,
    distance      INTEGER NOT NULL,
    stroke        TEXT NOT NULL,
    is_relay      INTEGER NOT NULL DEFAULT 0,
    rank          INTEGER,
    heat          INTEGER,
    lane          INTEGER,
    name          TEXT NOT NULL,
    birth_year    INTEGER,
    team          TEXT,
    time_str      TEXT,
    time_sec      REAL,
    points        REAL,
    note          TEXT,
    splits        TEXT                    -- JSON: {"50m": "29.34", ...}
);

-- 接力队成绩
CREATE TABLE relay_teams (
    id            INTEGER PRIMARY KEY,
    event_id      INTEGER NOT NULL REFERENCES events(id),
    meet_id       INTEGER NOT NULL REFERENCES meets(id),
    gender        TEXT NOT NULL,
    age_group     TEXT NOT NULL,
    distance      INTEGER NOT NULL,
    stroke        TEXT NOT NULL,
    rank          INTEGER,
    heat          INTEGER,
    lane          INTEGER,
    team          TEXT,
    time_str      TEXT,
    time_sec      REAL,
    points        REAL,
    note          TEXT
);

-- 接力棒次（姓名可被检索）
CREATE TABLE relay_legs (
    id            INTEGER PRIMARY KEY,
    relay_team_id INTEGER NOT NULL REFERENCES relay_teams(id),
    meet_id       INTEGER NOT NULL REFERENCES meets(id),
    leg_no        INTEGER,
    name          TEXT NOT NULL,
    birth_year    INTEGER,
    split_str     TEXT,
    split_sec     REAL,
    cumulative_str TEXT
);

-- 团体总分
CREATE TABLE team_totals (
    id            INTEGER PRIMARY KEY,
    meet_id       INTEGER NOT NULL REFERENCES meets(id),
    gender        TEXT NOT NULL,          -- 分项:M/F 合计:X
    rank          INTEGER,
    team          TEXT NOT NULL,
    total         REAL,
    subtotal      REAL
);

-- 新创纪录
CREATE TABLE records (
    id            INTEGER PRIMARY KEY,
    meet_id       INTEGER NOT NULL REFERENCES meets(id),
    gender        TEXT,
    age_group     TEXT,
    event_name    TEXT,
    round         TEXT,
    new_time      TEXT,
    new_sec       REAL,
    category      TEXT,
    creators      TEXT,
    team          TEXT,
    rec_date      TEXT,
    old_time      TEXT,
    raw           TEXT
);

CREATE INDEX idx_events_meet      ON events(meet_id);
CREATE INDEX idx_events_key       ON events(gender, distance, stroke, age_group);
CREATE INDEX idx_results_name     ON results(name);
CREATE INDEX idx_results_name_birth ON results(name, birth_year);
CREATE INDEX idx_results_event    ON results(event_id);
CREATE INDEX idx_results_key      ON results(gender, distance, stroke, age_group, time_sec);
CREATE INDEX idx_results_team     ON results(team);
CREATE INDEX idx_relay_legs_name  ON relay_legs(name);
CREATE INDEX idx_relay_legs_rt    ON relay_legs(relay_team_id);
CREATE INDEX idx_tt_meet          ON team_totals(meet_id);
CREATE INDEX idx_records_meet     ON records(meet_id);

-- 姓名对应的唯一出生年（用于把「无出生年站点」的成绩归并到同一人）
CREATE VIEW v_birth AS
SELECT name, CASE WHEN COUNT(DISTINCT birth_year) = 1
                  THEN MIN(birth_year) END AS canon_birth
FROM results WHERE birth_year IS NOT NULL
GROUP BY name;

-- 便捷视图：个人成绩 + 站点信息（出生年已回填）
CREATE VIEW v_results AS
SELECT r.id, r.name,
       COALESCE(r.birth_year, b.canon_birth) AS birth_year,
       r.team, r.gender, r.age_group,
       r.distance, r.stroke, r.is_relay, m.station, m.date AS meet_date,
       m.id AS meet_id, r.rank, r.heat, r.lane, r.time_str, r.time_sec,
       r.points, r.note, r.splits, r.event_id
FROM results r
JOIN meets m ON m.id = r.meet_id
LEFT JOIN v_birth b ON b.name = r.name;
