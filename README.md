# 新生活指南 / New Living Guide

永久免费、免注册。母品牌下六个仓，顺序已锁定：

**工具仓 → 资料仓 → 创意仓 → 经验仓 → 娱乐仓 → 需求仓**

访客站只读内容。管理站单独进程，口令登录后改同一份 JSON。点赞记在另一份小文件里，不改内容，也不因此重建整站。

AI 运维入口：[docs/ai-project-handbook.md](docs/ai-project-handbook.md)（域名见部署手册。当前偏好是模式 A：访客 `www.xinshenghuozhinan.com`，后台 `admin.xinshenghuozhinan.com`。`xv911.cn` 已放弃。每次部署仍要问主机名。签名部署见 `docs/auto-deploy.md`）。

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

GitHub 采集不用先配来源：在采集模块里勾选 GitHub，点「开始」即可。下面是其他网站，或要换成自己的搜索时，再手工添加来源。

1. 在管理站登录，打开「爬虫工作台 → 配置来源」。每个来源填写名称、格式和公开 HTTPS 地址，选默认目标仓、条目种类及热度表示。内置格式可点「填入该格式示例」。最多六个来源。
2. 回工作台，点「运行全部来源」，也可以在来源状态里单独抓取。每批每源最多读取 25 条，新候选追加到同一张表、标成「待审核」，不会覆盖已收录条目。相同网址会跳过。GitHub 以 `owner/repo` 为准，同名的另一个仓库不会在抓取时被丢掉。其他来源仍会跳过相同标题。失败保留已有候选，状态里显示原因和重试时间。
3. 按来源、仓、状态或标题/网址筛选，点「审阅候选」。可以调整目标仓、种类、标题和网址短名，补上中文推荐理由与标签。点「更新访客预览」，满意后点「确认收录」。也可以留待审核，或驳回后再恢复待审。
4. 「确认收录」把这一条保存到共享内容 JSON，状态从「待审核」变成「已收录」，不会再多出一行。不需要导入、导出或开内容 PR。访客站只读取已收录（`published`）条目；使用静态构建的部署要用更新后的 JSON 重新构建才会显示。

| 格式 | 可用示例 | 热度含义 |
|---|---|---|
| GitHub 公开仓库搜索 | `https://api.github.com/search/repositories?q=topic%3Aproductivity+stars%3A%3E100+fork%3Afalse+archived%3Afalse&sort=stars&order=desc&per_page=10` | 仓库星标数，非本站点赞 |
| itch.io 网页游戏评分榜 | `https://itch.io/games/top-rated/platform-web.xml` | 来源评分榜里的次序；不是下载或游玩次数 |
| YouTube 频道视频 Atom | `https://www.youtube.com/feeds/videos.xml?channel_id=UCLA_DiR1FfKNvjuUpBHmylQ`（NASA） | 只读上游公开的播放量字段；缺失就标「无热度数据」，不把上传先后当排名 |
| Apple Music 歌曲榜 | `https://rss.marketingtools.apple.com/api/v2/us/music/most-played/25/songs.json` | 指定地区榜单的次序；不是实际播放量 |
| 自有或获许可 RSS 2.0 / Atom | HTTPS 订阅地址；RSS 条目 `title/link` 或 Atom `title` 与备用链接 | 默认无热度；仅频道明确按热度排榜时选择榜单位置 |
| 自有或获许可 JSON / JSON Feed | HTTPS；对象数组或 `{"items":[{"title":"示例","url":"https://your-site.com/item","stats":{"views":51}}]}` | 可选 `stats.views` 一类数字字段，或已明确排名的列表 |

内置适配器使用上表的公开端点，不登录，不下载图片或仓库，也不抓取普通网页。手动抓取可以不带令牌。每日任务如果配置了 `GITHUB_TOKEN`，只把它发给 `api.github.com`。YouTube 只允许填频道 `channel_id`，Apple Music 可切换两字母区号以及 10/25 条榜单；GitHub 可改公开搜索查询，`per_page` 必须为 1–25。不把各来源热度相加或混排。来源可能因地区或限流不可用，留意状态并遵守适用条款；不要用通用适配器绕过限制。仅为你拥有或获许可的通用订阅配置精确主机 `NLG_CRAWLER_ALLOWED_HOSTS`，不要填带账号、密钥或签名参数的订阅网址。没有 Gitee 发现源。

管理站单进程运行。每次只请求一个来源，单次请求最多 8 秒 / 1.5 MB，每个地址至少间隔一分钟，并遵守上游重试指示。只接受允许的公开 HTTPS 地址，由服务端核验 DNS 并固定连接地址；跳转不能离开来源主机和适配器路径规则。私有配置、候选和预览保存在 `.admin-private/crawler.json`（可配置 `NLG_CRAWLER_PATH`）；该路径只能由管理用户读写，不要放进公开目录或提交 Git。抓取只读内容供查重；更改来源规则或删除来源会清掉该来源的私有候选和预览，不影响已收录条目。

管理站写入 `NLG_ENTRIES_PATH` 指定的内容文件，访客构建需读取同一份内容。收录时再次查重和校验，备份原文件并原子保存；不会覆盖已有条目或修改赞，不会推送 Git 或触发自动部署。逐条收录在 `NLG_BACKUPS_PATH` 下的 `crawler-*` 备份只包含收录前的 `entries.json`；下节的命令还会备份模板和已有的赞数文件。

## 首页底部的临时管理入口

默认关闭，而且只在首页六仓下面、页脚上面。其他页面没有这个链接。它不会跳过登录。

打开时，在**构建访客站**之前设置（正式环境把内容路径换成服务器上的绝对路径）：

```bash
PUBLIC_NLG_ADMIN_DEBUG=1 \
  PUBLIC_NLG_ADMIN_URL=https://admin.xinshenghuozhinan.com/crawler \
  NLG_ENTRIES_PATH=/var/lib/xv/content/entries.json \
  NLG_LIKES_PATH=/var/lib/xv/likes/likes.json \
  npm run build
```

`PUBLIC_NLG_ADMIN_DEBUG` 必须正好是 `1`。`PUBLIC_NLG_ADMIN_URL` 必须是合法的 https 地址，不能带用户名或口令。本机开发才允许 `http://localhost`。网址无效时，页面上不出现链接，也不会写出后台地址。

关掉：把 `PUBLIC_NLG_ADMIN_DEBUG` 设为 `0`（或删掉这两行），重新构建并发布访客站。只重启进程不会消失，因为这两个变量是构建时写进页面的。

## 后台口令

`ADMIN_PASSWORD` 是打开后台 `/crawler` 时要输入的口令。已确认的偏好地址是 `https://admin.xinshenghuozhinan.com/crawler`。每次部署仍以当时确认的主机名为准。`xv911.cn` 已放弃。这不是腾讯云控制台里的「重置密码」，那个改的是登录云服务器的密码。

口令写在服务器的 `/etc/xv/admin.env`，不要提交 Git，不要写进首页链接。至少 8 位，建议只用字母和数字，不要空格，也不要 `#`。同一文件里的 `ADMIN_SESSION_SECRET` 是另一串，至少 16 位，不要和口令相同。改完需要重启管理进程，新的登录才会用新口令。

## 采集模块

平时用后台，不必先敲命令。登录后打开爬虫工作台，最上面是「采集模块」。程序会自己列出已经装上的模块。现在只有一行 **GitHub 采集**。以后要加 Gitee，只要在 `apps/admin/crawler-modules/` 放一个新的模块文件，这一页就会多出一行。现在没有 Gitee 发现模块。

每一行可以：

1. 勾选。勾上之后，用「开始所选」一起跑，或用「打开所选的自动运行」一起打开定时。
2. 点「开始」：马上跑一轮。这一轮只读 GitHub 官方接口，不克隆仓库。
3. 点「暂停」：停掉正在跑的这一轮，并关掉自动运行。之前如果开着自动，点「恢复」会把自动运行重新打开。
4. 点「打开自动」或「关闭自动」：管到点跑不跑。默认时间是每天早上 8:00（上海）。只有管理站进程开着，到点才会跑。
5. 点「设置」：改默认搜索词（默认 `stars:>100`）、待审大约几条（默认 10）、只看最近多少天有更新（默认 180），以及自动运行时间。没有自建 GitHub 来源时，点开始就用这组默认值。下面还有一块 JSON，对不上格式就不保存，也不能在这里写命令或密钥。同一页可以下载或导入采集方案。

GitHub 这一轮做两件事：

1. 检查已收录、来源是 `github.com` 的链接。正常、已改名、已归档、找不到或暂时连不上，都只记在私有爬虫文件里。连续 3 次找不到才标成「链接待处理」。不取消发布，也不改条目里的链接。
2. 没有自建 GitHub 来源时，用设置里的默认搜索（出厂是星标大于 100 的公开仓库）。已保存的 GitHub 来源优先于默认搜索。两种都会排除 fork 和已归档，按星标排序，并加上最近一段时间内有推送的条件。已经在库里、待审或驳回过的仓库会跳过。待审少于设置的条数时才补新的，已有的待审不会被清掉。最多再看 3 页。已收录的链接只打标，不删除。

项目是不是以英文为主，只看简介；简介为空才读 README 开头的文字。英文为主时，调用腾讯云写成简短中文说明，放在上面，按「来源 / 能干什么 / 怎么用 / 去哪下载」分节，有内容才写那一节，不要逐句对译。英文原文留在说明下面。不是英文为主就不调用。审阅页先显示中文，再显示原文。没有密钥或接口失败时，待审还在，中文说明留空。确认收录仍然要人在后台点。

README 里的图片只保存 https 热链，按出现顺序尽量全部写入候选和条目的 `image_urls`，最多 100 条。不下载图片，也不把图片文件写进服务器或 Git。没有图就空着，不用作者头像充数。相对路径按 README 的发布地址换成 `raw.githubusercontent.com` 链接。

勾选 GitHub，点「开始」即可。不必先保存搜索来源。连不上 `api.github.com`、未授权或被限流时，失败记在状态里，并写明是连接或 `GITHUB_TOKEN` 的问题，待审保持昨天的名单。没有腾讯云密钥时跳过中文说明，候选仍然保留。

### 采集方案

设置页有「下载当前方案」和「导入方案」。选一个 JSON 文件，或把内容贴进文本框，再点导入。导入前会检查格式；对不上就拒绝，不改现有设置，也不动待审和已收录内容。不导入时仍用出厂默认值，点开始就能采。

方案里没有令牌、密钥、候选或已收录内容。字段如下：

| 字段 | 含义 |
|---|---|
| `format` | 固定 `nlg-crawler-template` |
| `version` | 固定 `1` |
| `module` | 固定 `github` |
| `name` | 给人看的名字。导入不改模块名称 |
| `cron` | 五段时间，按上海时间。`0 8 * * *` 是每天早上 8:00 |
| `timezone` | 只能是 `Asia/Shanghai` |
| `auto` | 是否打开自动运行。`true` 会打开，并取消暂停 |
| `settings.query` | 没有自建来源时用的搜索词。默认 `stars:>100`。只用字母、数字和 `:><.+_*= -` |
| `settings.pendingTarget` | 待审大约几条。1–30，默认 10 |
| `settings.activityDays` | 只看最近多少天有更新。7–3650，默认 180 |
| `filters.fork` | 必须是 `false` |
| `filters.archived` | 必须是 `false` |
| `filters.sort` | 必须是 `stars` |
| `filters.recentlyPushed` | 必须是 `true`。运行时会加上最近有推送 |

`filters` 可以整组省略，运行时仍按上表排除 fork、已归档，并按星标和最近更新筛选。搜索词里如果自己写了 `fork:` 或 `archived:`，运行时也会改回 `false`。

自动开关、时间表和模块设置写在爬虫文件旁边的 `crawler-modules.json`（例如 `/var/lib/xv/admin/crawler-modules.json`）。这个文件不进 Git，里面也没有令牌。令牌仍在 `/etc/xv/admin.env`。

「运行来源」还是原来的手动抓取。采集模块里的「开始」跑的是上面这一轮每日任务。

### 命令行（可选）

后台按钮够用时，不必再挂定时命令。需要在服务器上手动再跑一轮时：

```bash
node --env-file=/etc/xv/admin.env scripts/crawler-daily.mjs
```

也可以 `npm run crawler:daily`。这和后台的「开始」一样，是手动的一轮。它不看「暂停」；暂停只关掉后台里的自动运行。若后台已经打开自动运行，不要再挂下面的 cron，否则同一天可能跑两轮。锁会挡住重叠的那一次。

进程退出码：`0` 表示这一轮已经记完（上游失败也算记完）；`1` 表示本机配置或文件有问题；`2` 表示上一轮还在跑。内容 JSON 不会被这条命令修改。

| 变量 | 作用 |
|---|---|
| `GITHUB_TOKEN` | 可选。GitHub 公开仓库的只读令牌，只发给 `api.github.com`。不要授予写入、删除或管理权限。 |
| `TENCENT_AGENT_API_KEY` | 可选。TokenHub 控制台的 API Key，请求头用 `Authorization: Bearer`。没有它就跳过中文说明。写在 `/etc/xv/admin.env`，改完重启后台。不要打印。 |
| `TENCENT_AGENT_BASE_URL` | 可选。默认 `https://tokenhub.tencentmaas.com/v1`，实际请求 `/v1/responses`。只接受这个主机。 |
| `TENCENT_AGENT_MODEL` | 可选。默认 `hy4-flash`。也可以设 `hy4`。 |
| `NLG_ENTRIES_PATH` / `NLG_CRAWLER_PATH` | 生产必须是仓库外的绝对路径。每日任务读内容、只写爬虫私有文件。 |

后台不读取 `AGENT_ID` 或 `TENCENT_AGENT_API_ID`。翻译只用 TokenHub 的 API Key，不把 `ak-` 应用密钥当成这把密钥。

下面两段是给服务器管理员看的示例，仓库不会把它安装到机器上。

cron 示例（`/etc/cron.d/nlg-crawler`，路径和用户按实际机器改）：

```cron
CRON_TZ=Asia/Shanghai
0 8 * * * nlg-admin cd /opt/xv/current && /usr/bin/node --env-file=/etc/xv/admin.env scripts/crawler-daily.mjs >> /var/lib/xv/admin/crawler-daily.log 2>&1
```

systemd 示例（同样不要直接当成已经启用的服务）：

```ini
# /etc/systemd/system/nlg-crawler.service
[Service]
Type=oneshot
User=nlg-admin
WorkingDirectory=/opt/xv/current
ExecStart=/usr/bin/node --env-file=/etc/xv/admin.env scripts/crawler-daily.mjs

# /etc/systemd/system/nlg-crawler.timer
[Timer]
OnCalendar=*-*-* 08:00:00
Timezone=Asia/Shanghai
Persistent=true
```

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
