# 全国游泳城市系列赛 · 成绩查询与分析系统

把 10 站官方成绩册 PDF 解析入库，提供按姓名查询、跨站排行、团体总分与纪录查询的本地网页系统。
纯本地运行，无需联网。

## 目录结构

```
Swim/
├── （成xxxx-成绩册）…….pdf          原始成绩册（10 站，保持不动）
└── swim-system/
    ├── backend/
    │   ├── parser.py                 PDF → 结构化记录（列宽模板 + 字段类型语法）
    │   ├── schema.sql                SQLite 表结构与视图
    │   ├── build_db.py               解析全部 PDF 并建库
    │   ├── app.py                    FastAPI 后端 + 静态前端
    │   └── requirements.txt
    ├── frontend/
    │   ├── index.html                单页界面（5 个功能页签）
    │   ├── app.js                    前端逻辑（原生 JS，无外部依赖）
    │   └── styles.css
    ├── data/swim.db                  SQLite 数据库（可随时重建）
    ├── 启动系统.bat                   一键启动
    └── README.md
```

## 启动

**首次准备**（已装好可跳过）

```powershell
python -m pip install -r backend/requirements.txt
```

**建库 / 换新成绩册后重建**（PDF 放在 `Swim/` 目录下即可）

```powershell
cd backend
python build_db.py
```

**启动服务**

```powershell
双击 “启动系统.bat”
```

浏览器打开 <http://127.0.0.1:8000> 。

## 功能

| 页签 | 内容 |
| --- | --- |
| 运动员查询 | 输入姓名（支持片段）→ 个人最好成绩卡片、成绩趋势折线、全部个人成绩（含分段与名次/该项目总人数）、接力出场记录 |
| 项目排行 | 按性别/年龄组/距离/泳姿筛选：跨站个人最好成绩排行 + 各站同项目名次对比 |
| 分站概览 | 10 站的参赛规模卡片、各站成绩/人数/队伍统计、项目分布 |
| 团体总分 | 任一分站的女子/男子/团体总分榜 |
| 新创纪录 | 各站打破全国分龄纪录清单（类别 NGR/NHR…、创造者、原纪录） |

## 数据口径与已知情况

- 共 **10 站 / 2562 个项目 / 9155 条个人成绩 / 1351 支接力队 / 3406 个接力棒次 / 1085 条团体总分行 / 88 条新创纪录 / 3611 名运动员**。
- 出生年：延安、成都、合肥三站成绩册未印“出生年”列，这些站次的成绩出生年为空；系统会用同名运动员在其他站的唯一出生年自动回填（若同名存在多个出生年则不回填，避免张冠李戴）。
- 泳道：部分分站（如深圳、厦门）成绩册把第 10 道印成 `0`，库中按原样保留。
- 厦门站成绩表比其它站多一列 `R.T.`（反应时），解析时已剔除，不会污染分段。
- 接力棒次以“姓名 + 出生年 + 本棒成绩 + 累计成绩”入库，姓名可被检索；沈阳、烟台浮标救生接力第 2 棒源册不印出生年，已按“同站同名唯一出生年”回填，无法确定的留空。
- 青岛站有 4 个棒次成绩列印成 `*:0 -47` 之类乱码，这些棒次只保留了姓名与出生年，成绩为空。

## API

| 路径 | 说明 |
| --- | --- |
| `GET /api/meta` | 分站列表、可选筛选值、总量统计 |
| `GET /api/athletes/search?q=` | 按姓名（片段）检索运动员 |
| `GET /api/athletes/{name}?birth_year=` | 运动员详情：成绩、PB、趋势、接力 |
| `GET /api/rankings?gender=&distance=&stroke=&age_group=` | 跨站最好成绩排行 |
| `GET /api/rankings/by-event?distance=&stroke=` | 同项目各站名次对比 |
| `GET /api/events?meet_id=&gender=&distance=&stroke=&age_group=` | 项目列表 |
| `GET /api/events/{id}` | 单个项目的全部成绩（接力附棒次） |
| `GET /api/teams`、`GET /api/teams/{team}` | 代表队列表 / 明细 |
| `GET /api/team-totals?meet_id=&gender=` | 团体总分 |
| `GET /api/records?meet_id=` | 新创纪录 |
| `GET /api/stats/overview` | 分站规模、项目分布、年龄组分布 |

交互式接口文档：<http://127.0.0.1:8000/docs>

## 扩展方向

- 拿到更多站次成绩册后，放入 `Swim/` 目录并重新执行 `python build_db.py` 即可自动并入（无需改代码）。
- 需要更细的分析（如分龄组别全国排名百分位、队内贡献度、同一运动员跨年度对比）可在 `app.py` 增加查询接口，前端加对应页签。
