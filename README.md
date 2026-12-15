# 新生活指南 / New Living Guide

永久免费、免注册。母品牌下六个仓，顺序已锁定：

**工具仓 → 资料仓 → 创意仓 → 经验仓 → 娱乐仓 → 需求仓**

访客站只读内容。管理站单独进程，口令登录后改同一份 JSON。点赞记在另一份小文件里，不改内容，也不因此重建整站。

AI 运维入口：[docs/ai-project-handbook.md](docs/ai-project-handbook.md)（域名部署见同目录下的部署手册与双域名配置）。

## 怎么在本机打开

```bash
git clone https://gitee.com/xu-yatong/New-Living-Guide.git
cd New-Living-Guide
npm ci
```

访客站和点赞在同一个开发进程里。管理站另开，并且要口令。把 `.env.example` 抄成 `.env` 并换掉口令和签名密钥，或在 `npm run dev:admin` 前设置环境变量：

```bash
npm run dev -- --background
node --env-file=.env apps/admin/server.mjs
```

- 访客站：终端里的地址，默认 **http://localhost:4321**
- 点赞：`/api/likes/`，只改赞的计数文件。页面是事先生成的，点赞不会把整站再构建一遍
- 管理站：**http://127.0.0.1:8787**（单独进程，不要挂在访客站下面）

若要把点赞拆出去单独跑：`npm run dev:likes`（默认 `127.0.0.1:8788`）。逻辑和访客站里的接口是同一份。

## 生产数据与代码分开

`data/entries.json` 保留 CrossDesk 等种子数据，也是非生产本机开发的默认内容文件。生产不能读写这些仓库内的副本；只有确认是首次安装、没有现有生产数据时，才用种子创建一份外置内容。更新代码、构建、重启和回退均不要覆盖外置文件。

访客构建和运行进程都配置同一组绝对路径，例如：

```bash
export NLG_ENTRIES_PATH=/var/lib/xv/content/entries.json
export NLG_LIKES_PATH=/var/lib/xv/likes/likes.json
npm run build
HOST=127.0.0.1 PORT=4321 node dist/server/entry.mjs
```

生产后台用 `node --env-file=/etc/xv/admin.env apps/admin/server.mjs`；在受保护的环境文件中设置 `NODE_ENV=production`（或 `NLG_REQUIRE_EXTERNAL_DATA=1`）、登录和会话变量、同一份 `NLG_ENTRIES_PATH`，以及以下私有路径：

| 变量 | 示例 |
|---|---|
| `NLG_CRAWLER_PATH` | `/var/lib/xv/admin/crawler.json` |
| `NLG_AUDIT_PATH` | `/var/lib/xv/admin/audit.log` |
| `NLG_BACKUPS_PATH` | `/var/lib/xv/admin/backups` |

默认 `npm run build` 是生产构建；构建和 Node 产物启动都拒绝未配置或指向仓库内的内容／点赞路径。严格模式下，后台同样拒绝缺省、仓库内或经符号链接指回仓库的路径。内容文件必须先存在；点赞、候选、日志和备份可按需创建。给后台内容写权限，给访客构建和运行进程只读权限；点赞接口单独写点赞文件。改已收录内容后用同一外置文件重新构建，访客站才会更新；管理预览不用等构建。

## 内容、模板、点赞

| 路径 | 谁可以写 | 作用 |
|------|----------|------|
| `NLG_ENTRIES_PATH` | 只有管理进程 | 六仓条目。访客站只读已发布的。`data/entries.json` 仅作种子或本地开发默认 |
| `templates/vaults/` | 随代码改 | 六仓列表卡、详情、空状态。访客站和管理预览调用同一套 |
| `NLG_LIKES_PATH` | 只有点赞进程 | 全球赞数。不进内容 JSON；本地默认 `data/likes.json`，不提交 |

草稿和已归档不会出现在访客站。「随便逛逛」只在已发布条目里随机开一条；一条都没有就说明还是空的。

需求仓只收 `agent` 或 `crawler` 写入的条目。访客只能点赞。配图和安装包都是外链，本站不存文件。

登录这一版是口令 + HttpOnly 会话，密钥放在环境变量里。后面换成 Passkey。

## 从公开订阅找候选

1. 在管理站登录，打开「爬虫工作台 → 配置来源」。每个来源填写名称、格式和公开 HTTPS 地址，选默认目标仓、条目种类及热度表示。内置格式可点「填入该格式示例」。最多六个来源。
2. 回工作台，点「运行全部来源」，也可以在来源状态里单独抓取。每批每源最多读取 25 条，新候选追加到同一张表、标成「待审核」，不会覆盖已收录条目。相同网址或标题会跳过；失败保留已有候选，状态里显示原因和重试时间。
3. 按来源、仓、状态或标题/网址筛选，点「审阅候选」。可以调整目标仓、种类、标题和网址短名，补上中文推荐理由与标签。点「更新访客预览」，满意后点「确认收录」。也可以留待审核，或驳回后再恢复待审。
4. 「确认收录」把这一条保存到共享内容 JSON，状态从「待审核」变成「已收录」，不会再多出一行。不需要导入、导出或开内容 PR。访客站只读取已收录（`published`）条目；使用静态构建的部署要用更新后的 JSON 重新构建才会显示。

| 格式 | 可用示例 | 热度含义 |
|---|---|---|
| GitHub 公开仓库搜索 | `https://api.github.com/search/repositories?q=topic%3Aproductivity+stars%3A%3E100&sort=stars&order=desc&per_page=10` | 仓库星标数，非本站点赞 |
| itch.io 网页游戏评分榜 | `https://itch.io/games/top-rated/platform-web.xml` | 来源评分榜里的次序；不是下载或游玩次数 |
| YouTube 频道视频 Atom | `https://www.youtube.com/feeds/videos.xml?channel_id=UCLA_DiR1FfKNvjuUpBHmylQ`（NASA） | 只读上游公开的播放量字段；缺失就标「无热度数据」，不把上传先后当排名 |
| Apple Music 歌曲榜 | `https://rss.marketingtools.apple.com/api/v2/us/music/most-played/25/songs.json` | 指定地区榜单的次序；不是实际播放量 |
| 自有或获许可 RSS 2.0 / Atom | HTTPS 订阅地址；RSS 条目 `title/link` 或 Atom `title` 与备用链接 | 默认无热度；仅频道明确按热度排榜时选择榜单位置 |
| 自有或获许可 JSON / JSON Feed | HTTPS；对象数组或 `{"items":[{"title":"示例","url":"https://your-site.com/item","stats":{"views":51}}]}` | 可选 `stats.views` 一类数字字段，或已明确排名的列表 |

内置适配器使用上表的公开端点，不带令牌、不登录、不下载图片或媒体，也不抓取普通网页。YouTube 只允许填频道 `channel_id`，Apple Music 可切换两字母区号以及 10/25 条榜单；GitHub 可改公开搜索查询，`per_page` 必须为 1–25。不把各来源热度相加或混排。来源可能因地区或限流不可用，留意状态并遵守适用条款；不要用通用适配器绕过限制。仅为你拥有或获许可的通用订阅配置精确主机 `NLG_CRAWLER_ALLOWED_HOSTS`，不要填带账号、密钥或签名参数的订阅网址。

管理站单进程运行。每次只请求一个来源，单次请求最多 8 秒 / 1.5 MB，每个地址至少间隔一分钟，并遵守上游重试指示。只接受允许的公开 HTTPS 地址，由服务端核验 DNS 并固定连接地址；跳转不能离开来源主机和适配器路径规则。私有配置、候选和预览保存在 `.admin-private/crawler.json`（可配置 `NLG_CRAWLER_PATH`）；该路径只能由管理用户读写，不要放进公开目录或提交 Git。抓取只读内容供查重；更改来源规则或删除来源会清掉该来源的私有候选和预览，不影响已收录条目。

管理站写入 `NLG_ENTRIES_PATH` 指定的内容文件，访客构建需读取同一份内容。收录时再次查重和校验，备份原文件并原子保存；不会覆盖已有条目或修改赞，不会推送 Git 或触发自动部署。逐条收录在 `NLG_BACKUPS_PATH` 下的 `crawler-*` 备份只包含收录前的 `entries.json`；下节的命令还会备份模板和已有的赞数文件。

临时首页入口默认关闭。仅需调试时，为访客站构建设置 `PUBLIC_NLG_ADMIN_DEBUG=1` 和 `PUBLIC_NLG_ADMIN_URL=https://你的管理域名/crawler`（请换成真实 HTTPS 地址）；关闭后重新构建可移除入口。管理站仍要求登录，访客进程没有管理 API。

## 备份

快照内容 JSON、分仓模板，以及已经存在的赞数文件：

```bash
npm run backup
npm run restore -- /绝对路径/到/备份目录 --confirm
```

恢复会覆盖目标文件，请先保留当前数据、核对快照和目标。无论是否生产环境，恢复必须显式加 `--confirm`，且 `NLG_ENTRIES_PATH` 和快照含点赞时的 `NLG_LIKES_PATH` 必须是外置绝对路径。模板默认不恢复；确需恢复外置模板时另加 `--restore-templates`，并设外置 `NLG_TEMPLATES_DIR`。备份目录不进公开页面或 Git。

## 检查

```bash
npm test
```
