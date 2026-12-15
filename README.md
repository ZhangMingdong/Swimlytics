# 2026 第五届全国游泳城市系列赛 · 成绩册数据集与查询系统

10 站官方成绩册（成人组）的解析结果、本地查询系统，以及可直接发布到 GitHub Pages 的纯静态网页版。

**数据规模**：10 站 / 2562 个项目 / 9155 条个人成绩 / 1351 支接力队 / 3406 个接力棒次 / 1085 条团体积分行 / 88 条新创纪录 / 3611 名运动员。

## 目录

```
Swim/
├── .github/workflows/          push 后直接把 swim-web/site 发布到 Pages
├── （成MMDD-成绩册）…….pdf     10 站原始成绩册（本地文件，不入库）
├── swim-system/                本地完整系统（PDF → SQLite → FastAPI → 网页），源码见私有仓库
│   ├── backend/                parser.py / schema.sql / build_db.py / app.py
│   ├── frontend/               单页界面（原生 JS，无外部依赖）
│   └── data/swim.db            数据库（本地生成，不入库，可由 PDF 重建）
└── swim-web/                   静态展示站（发布到 GitHub Pages 的就是这里）
    ├── export_static.py        swim.db → site/data/*.json
    ├── site/                   发布目录（已含导出的 JSON）
    ├── 本地预览.bat
    └── README.md               本地预览与发布步骤
```

## 仓库里有什么

入库的只有**静态展示站**（`swim-web/site/`，约 3 MB，克隆后可直接预览、直接发布）和导出脚本。

**不入库**的三类：原始 PDF（`*.pdf`）、SQLite 数据库（`swim-system/data/*.db`）、以及 `swim-system/` 整套源码（`.gitignore` 已整目录排除）。本地完整系统的源码在私有仓库 **`ZhangMingdong/Swimlytics-System`**。

## 两个入口

- **本地系统**（功能全、可随时重建库，源码在私有仓库 `ZhangMingdong/Swimlytics-System`）：`cd swim-system/backend && python app.py` → <http://127.0.0.1:8000>
- **静态网页版**（零后端，对外发布用）：双击 `swim-web/本地预览.bat` → <http://127.0.0.1:8100>

## 功能

| 页签 | 内容 |
| --- | --- |
| 运动员查询 | 姓名（支持片段）→ 各项目 PB 卡片、成绩趋势折线、全部个人成绩（名次/该项目总人数/分段/得分）、接力出场记录 |
| 项目排行 | 按性别/年龄组/距离/泳姿筛选：跨站最好成绩排行 + 各站同项目名次对比 |
| 分站概览 | 各站参赛规模、成绩/人数/队伍统计、项目分布 |
| 团体总分 | 各站女子/男子/团体总分榜 |
| 新创纪录 | 各站打破的分龄纪录清单（类别、创造者、原纪录） |

## 数据口径

- 延安、成都、合肥三站成绩册未印「出生年」列，这些站成绩的出生年按「同名运动员在其他站的唯一出生年」回填；同名多出生年的不合并（全库 26 例真实同名）。
- 厦门站成绩表多一列 `R.T.`（反应时），解析时剔除；深圳等站第 10 道印为 `0`，按原样保留。
- 青岛站有 4 个接力棒次成绩列印成 `*:0 -47` 之类乱码，仅保留姓名与出生年。

## 发布

见 `swim-web/README.md`。仓库根目录即 `Swim/`，push 到 GitHub 后在 Settings → Pages 选 `GitHub Actions`，
流水线只做一件事：把 `swim-web/site` 发布上线——不装 Python、不解析 PDF，秒级完成。
