# 游泳成绩查询 · 纯静态网页版

把 `swim-system` 里 SQLite 的数据导出成 JSON，配一套纯前端页面，**不需要后端、不需要服务器**，可以挂在
GitHub Pages / Cloudflare Pages / 任何静态托管或对象存储上。

与原系统（FastAPI + SQLite）并存，两者互不影响：原系统继续本地跑，这份只做对外发布。

## 目录

```
swim-web/
├── export_static.py          读 ../swim-system/data/swim.db -> 写 site/data/*.json
├── site/                     站点根目录（发布的就是这个目录）
│   ├── index.html
│   ├── app.js                查询逻辑（全在浏览器内存里算，无后端）
│   ├── styles.css
│   └── data/
│       ├── meta.json         分站、筛选项、总量（2 KB）
│       ├── results.json      9155 条个人成绩（2.2 MB）
│       ├── relays.json       3406 个接力棒次（0.6 MB）
│       └── extra.json        团体总分、新创纪录、分站规模（0.1 MB）
├── 本地预览.bat              起 http://127.0.0.1:8100
└── README.md
```

首屏一次性拉这三个 JSON（合计 3 MB，GitHub Pages 走 gzip 后约 700 KB），之后所有查询、排行、趋势图都在本地完成，切换页签不再发请求。

## 本地预览

先导出数据（数据库变化后重跑一次即可）：

```powershell
cd C:\Mingdong\03_AAAResearch\13_Sports\Swim\swim-web
python export_static.py
```

再双击 `本地预览.bat`，或：

```powershell
cd site
python -m http.server 8100
```

打开 <http://127.0.0.1:8100> 。注意**不能直接双击 index.html**——浏览器会因 `file://` 跨域禁止读取 JSON。

## 发布到 GitHub Pages

仓库根目录就是 `Swim/`。**入库的只有代码和 `site/` 里已导出的静态结果**，原始 PDF 和数据库留在本地
（`.gitignore` 已排除），仓库只承担展示。

首次推送：

```powershell
cd C:\Mingdong\03_AAAResearch\13_Sports\Swim
git remote add origin https://github.com/<你的账号>/swim-results.git
git push -u origin main
```

然后到仓库 **Settings → Pages → Build and deployment → Source 选 `GitHub Actions`**。
流水线只做一件事：把 `swim-web/site` 原样发布上线（不装 Python、不解析 PDF），十几秒完成，
站点地址形如 `https://<账号>.github.io/swim-results/`。

不想用 Actions 也可以：`Settings → Pages → Source 选 Deploy from a branch`，目录选 `/docs`，
把 `site` 的内容放到 `docs/` 下提交（数据已在仓库里，无需构建）。

## 换成 Cloudflare Pages（大陆访问更稳一些）

仓库连到 Cloudflare Pages，Build command 留空，Build output directory 填 `swim-web/site` 即可。

## 更新数据

完整系统在本机跑，线上只是展示。拿到新成绩册后：

1. 新 PDF 放进 `C:\Mingdong\03_AAAResearch\13_Sports\Swim\`（不进 git）
2. 重建库 + 重新导出（服务在跑时先停掉 python 进程，否则 db 被占用）

   ```powershell
   cd C:\Mingdong\03_AAAResearch\13_Sports\Swim
   python swim-system/backend/build_db.py
   python swim-web/export_static.py
   ```
3. `git add swim-web/site/data && git commit -m "更新：XXX站" && git push`

提交里通常只有 4 个 JSON 变化（几百 KB 的 diff），Actions 会把新站点发布上去。

## 中英双语

右上角有 `EN / 中文` 切换按钮，选择记在浏览器 `localStorage`（`swimlang`）。切到英文时界面文案、分站名、泳姿、项目名都会英译；运动员姓名和代表队是官方中文名称，保留原文。
两套词表就在 `site/app.js` 顶部的 `EN` / `STATION_EN` / `STROKE_EN` 三个映射里，加词直接往里加。

## 注意

- **大陆访问速度**：`github.io` 时快时慢，这是 GitHub 的 CDN 在大陆的老问题。受众主要在国内、要求稳定
  的话，还是走「国内服务器 + 备案域名」那条路；这份静态版更适合发给同行、贴到社区或论文里当 demo。
- **数据公开**：仓库和页面都是公开的，内容来自公开成绩册（姓名 + 出生年 + 代表队）。如果不想让出生年
  大范围可检索，可以在 `export_static.py` 里把 `by` 字段去掉，前端会自动只显示"参赛 N 站"。
- 页面完全自包含：没有 CDN、没有外部字体、没有统计脚本，离线打开（用本地 http 服务）也能跑。
