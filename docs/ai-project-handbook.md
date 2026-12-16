# 新生活指南：AI 运维入口

## 1. 先区分代码更新和内容更新

新生活指南（New Living Guide）由两个进程组成：访客站用 Astro 预生成页面，由 Node 提供页面和动态点赞接口；私有后台 `apps/admin` 负责登录、编辑和爬虫审核。访客免注册，只能浏览已收录内容和点赞。

**更新代码只换页面结构、分仓模板、样式或程序。`git pull`、构建、重启和代码回退都不得覆盖生产数据。** 真数据放在仓库、发布目录和 Web 根目录之外。仓库 `data/*.json` 是首次安装的种子或本地开发样例，不是生产数据源。改字段结构时，先验证新代码能读旧数据；需要迁移是单独的数据变更，不得夹在普通代码更新里。

## 2. 从这里找到其他文档

- [AI 域名部署手册](./ai-deploy-domain-playbook.md)：每次重新部署前必问、DNS、Nginx、HTTPS、进程和环境变量。登录和改口令见下文。
- [xv911 双域名配置详解](./xv911-domain-setup.md)：已废弃的模式 B 记录。不要按它改 DNS、证书或 Nginx。`xv911.cn` 整域已放弃。
- [自动部署命令](./auto-deploy.md)：签名后的四个命令。配方会强制整份发布 `dist/client/`（含 `_astro/`），并在 CSS 不是 200 时回退代码。这不是跳过下面必问的授权。
- 管理站架构：设计背景和六仓共享模板。早期「内容走 PR」已被 [PR #6](https://github.com/xvyatong/xv/pull/6) 的确认收录流程取代；代码仍走 PR、人工合并。
- 域名与产品约定（仓库内指针，偏好文件不在本仓库）：当前偏好是模式 A。已确认的主机是访客 `https://www.xinshenghuozhinan.com/`，后台 `https://admin.xinshenghuozhinan.com/login`（`/crawler` 未登录会转到登录页）。`xv911.cn` 已放弃。这不是下一次部署的授权。部署前仍须完成[每次重新部署前必问](#6-每次重新部署前必问)。ICP 尚未备案，不要据此切换内地公网。

## 3. 确认真数据位置

这些是示例绝对路径。接手现有服务器时，先从实际运行配置核对路径，不要改成示例，也不要把密钥打印到日志或对话里。生产访客构建和 Node 入口都要求外置的 `NLG_ENTRIES_PATH`、`NLG_LIKES_PATH`；后台设置 `NODE_ENV=production` 或 `NLG_REQUIRE_EXTERNAL_DATA=1` 后，要求外置的内容、候选、审计和备份路径。严格模式拒绝缺省、相对路径和指回仓库的符号链接；内容文件要先存在。仓库内的默认值仅供开发。

| 数据 | 配置项及示例路径 | 谁使用 |
|---|---|---|
| 内容 `entries.json` | `NLG_ENTRIES_PATH=/var/lib/xv/content/entries.json` | 后台写；访客构建和进程只读，只展示 `published`。若条目使用 `body_path`，同目录下的 `bodies/` 也是内容数据。 |
| 点赞 `likes.json` | `NLG_LIKES_PATH=/var/lib/xv/likes/likes.json` | 访客站的点赞接口读写；后台审核与构建不修改。 |
| 爬虫来源和候选 | `NLG_CRAWLER_PATH=/var/lib/xv/admin/crawler.json` | 后台私有，含来源配置、待审候选及预览。 |
| 审计日志 | `NLG_AUDIT_PATH=/var/lib/xv/admin/audit.log` | 后台写，访客无权访问。 |
| 数据备份 | `NLG_BACKUPS_PATH=/var/lib/xv/admin/backups` | 后台收录时保留旧内容；运维完整快照另存。均不公开。 |
| 后台密钥 | `/etc/xv/admin.env`（也可用服务器已有的秘密存储） | 只给后台进程，包含 `ADMIN_PASSWORD`、`ADMIN_SESSION_SECRET`。改完必须重启后台进程。每日任务还可放 `GITHUB_TOKEN`（公开仓库只读）和 `TENCENT_AGENT_API_KEY`。翻译地址默认 `https://tokenhub.tencentmaas.com/v1`，请求头 `Authorization: Bearer`，模型默认 `hy4-flash`。可用 `TENCENT_AGENT_BASE_URL`、`TENCENT_AGENT_MODEL` 覆盖。后台不读 `AGENT_ID` 或 `TENCENT_AGENT_API_ID`。不放 Git、构建或 Web 根目录，也不要打印到聊天或日志。 |
| 部署签名密钥 | `/etc/xv/deploy.env` 的 `DEPLOY_HMAC_SECRET` | 只给部署代理。必须和后台口令、会话密钥不同。不进 Git，不写进日志，不放进请求正文。 | |

同机：后台可写内容目录并原子替换 JSON，访客只读，替换后读权限不丢。分机：`NLG_ENTRIES_PATH` 同名不等于文件共享；用已批准的私有共享存储，或把已收录内容及其引用的必要正文一起同步为访客只读快照，再构建。不要同步管理员状态或秘密，也不要用访客副本反向覆盖主文件。

## 4. 无覆盖更新检查表

1. **确认这次获准做什么。** 先完成[每次重新部署前必问](#6-每次重新部署前必问)（模式 A 主机名、后台口令、首页入口，以及下面的整份发布、Gitee 提交号、重启和 CSS 健康检查）。记下当前版本、目标提交、发布目录、各进程实际路径、访客构建路径和回退点。发布访客站时带上整份 `dist/client/`，包括 `_astro/`。Gitee 是国内主源（`https://gitee.com/xu-yatong/New-Living-Guide.git`）；拉取后核对 master 尖端的提交号。GitHub 合并不代表 Gitee 已同步。对不上就中止，不发布。后台目标版本须含合并后的 [PR #6](https://github.com/xvyatong/xv/pull/6) 或等效代码，以及已合并的采集模块。
2. **验证外置数据。** 检查真实路径（含挂载和符号链接目标）、已有内容文件、JSON 可读性和权限。预期应存在的数据找不到时，先查路径和挂载，停在只读检查；不要接受空构建，也不要拿仓库种子补上。只有确认首次安装、没有现有生产数据时，才可用种子创建新文件，不能覆盖同名文件。
3. **留可恢复快照。** 保留当前发布目录。按服务器备份机制保存内容（含外置正文）、赞数、爬虫状态、审计和所需运维配置；密钥只进受限备份或现有秘密管理系统。验证快照可读、恢复路径正确。仓库 `npm run backup` 只涵盖内容 JSON、模板和已有赞数，不能代替完整运营备份；审批前的单条备份也只涵盖原内容 JSON。
4. **在独立发布目录准备代码。** 拉取已确认版本，使用该版本要求的 Node，执行 `npm ci`；用开发样例或私有测试副本运行 `npm test`，不给测试注入生产写入路径。用访客对内容的只读权限、明确指定外置的 `NLG_ENTRIES_PATH` 和 `NLG_LIKES_PATH` 再执行 `npm run build`，不要把 JSON 复制进发布目录或从仓库复制到生产目录。新代码若不兼容旧文件，停下来验证兼容或另行确认迁移。
5. **切换代码并烟测。** 授权范围内切换到新产物，保留原服务环境、数据路径及权限，重启受影响的进程。核对访客首页、已有条目、点赞读取、后台登录和工作台；用测试数据确认待审不公开，普通烟测不给真实条目点赞或收录。核对未切换到仓库样本或空文件，数据路径和持久存储保持不变。
6. **失败先回退代码。** 切回上一版产物和服务配置，沿用当前数据，不自动运行 `npm run restore`。若确需恢复，先保全当前文件、核对快照及其后的新写入；脚本要求外置目标并显式加 `--confirm`，会覆盖内容及快照中的点赞。模板默认不恢复，只有额外指定 `--restore-templates` 和外置模板目录时才写入。

## 5. 爬虫确认收录后，怎样让访客看到

1. 登录后台的 `/crawler`。运行来源后，新候选和已收录条目在同一张表；待审或驳回仍保留在后台，不上访客站。
2. 审核并编辑预览后点「确认收录」。后台校验、查重、备份原内容并原子写入新条目的 `status: "published"` 到 `NLG_ENTRIES_PATH`。它不覆盖旧条目，不改赞数，也不导出文件、创建内容 PR 或自动上线。
3. 同机从同一份内容读取；分机先更新访客只读快照。用最新路径重建访客站并切换构建产物，确认该条目正常出现、待审仍不出现。点赞是运行时数据，不需重建。

## 5.1 每日 GitHub 任务

平时在后台 `/crawler` 的「采集模块」里操作。勾选 GitHub，点「开始」即可，不必先保存搜索来源。没有自建来源时，用内置热门公开仓库搜索（默认 `stars:>100`，排除 fork 和已归档，按星标，最近有更新），把待审补到大约 10 条。点「暂停」会停掉正在跑的这一轮，并关掉自动运行，直到点「恢复」；点「打开自动」后，只要管理站进程开着，就会按时间表跑（默认每天早上 8:00，上海）。设置页可以改搜索词、待审条数、最近多少天有更新，和时间表，也可以下载或导入采集方案。令牌仍在 `/etc/xv/admin.env`，不写进设置或方案文件。

这一轮只检查已收录的 GitHub 链接（只打标，不取消发布），并把待审补到设置里的条数（默认大约 10 条）。项目以英文为主时，才用腾讯云写成中文说明：放在上面，按「来源 / 能干什么 / 怎么用 / 去哪下载」各写一两句，没有的节留空，不要逐句对译。英文原文留在说明下面。没有 `TENCENT_AGENT_API_KEY` 就跳过说明，候选仍然保留。密钥是 TokenHub 控制台的 API Key，写在 `/etc/xv/admin.env`，默认请求 `https://tokenhub.tencentmaas.com/v1/responses`，请求体是 `instructions` 和 `input`，模型 `hy4-flash`。改完重启后台；不要把密钥打印到聊天或日志。后台不读 `AGENT_ID`，也不把 `ak-` 应用密钥当成这把密钥。不克隆仓库。README 里的图按热链尽量全部写入候选预览和条目，最多 100 条；没有图就空着，不下载、不入库。不加 Gitee 发现源，不自动确认收录。已保存的 GitHub 来源优先于内置搜索。

采集方案是 JSON。设置页点「下载当前方案」，或选择文件 / 粘贴后点「导入方案」。格式不对就拒绝，不改现有设置和候选。字段：`format` 固定 `nlg-crawler-template`，`version` 固定 `1`，`module` 固定 `github`，`cron`（上海时间，默认 `0 8 * * *`），`timezone` 只能是 `Asia/Shanghai`，`auto` 是否到点运行，`settings.query` / `pendingTarget` / `activityDays`，以及必须为排除 fork、排除已归档、按星标、最近有更新的 `filters`。完整说明见仓库 `README.md` 的「采集方案」。

自动开关写在爬虫文件旁边的 `crawler-modules.json`，不进 Git。`npm run crawler:daily` 仍可手动再跑一轮，它不看暂停。生产用外置的 `NLG_ENTRIES_PATH` 和 `NLG_CRAWLER_PATH`。若后台已打开自动运行，不要再挂 README 里的 cron。本仓库不往服务器安装定时任务。

## 6. 每次重新部署前必问

任何一次部署、重新部署或更新开始前都要问。包括只拉代码、只重新构建访客站、只重启后台。等用户回答并记下来，再改 DNS、Nginx、证书、环境变量，或构建、重启。偏好和上次的选择不是这一次的授权。没有答案就停在只读检查。不要把口令写进对话、日志、Git 或构建参数。细节和记录表在[部署手册](./ai-deploy-domain-playbook.md#每次重新部署前必问)。

**1. 域名（模式 A，每次都问主机名）**

问：这次访客的完整主机名、后台的完整主机名各是什么？裸域要不要跳到 `www`？两个服务放在哪台服务器？

当前偏好只供对照，不能代替这次的回答：**模式 A**。已确认的主机是访客 `www.xinshenghuozhinan.com`，后台 `admin.xinshenghuozhinan.com`。裸域 `xinshenghuozhinan.com` 是否跳到 `www`，每次仍要问。`xv911.cn` 已放弃，不要再为它新建 DNS、证书或站点。中文域名 `www.新生活指南.com`（`www.xn--6krx87am3bywltik.com`）不是现网访客站。ICP 尚未备案：主机名回答不等于允许把内地公网流量切过去。向接入商确认备案是否覆盖 `www` 和 `admin`。

**2. 后台口令**

问：这次是新建口令，沿用现有口令，还是要改？

口令在服务器 `/etc/xv/admin.env` 的 `ADMIN_PASSWORD`（至少 8 位）。同一文件要有另一串 `ADMIN_SESSION_SECRET`（至少 16 位，不能和口令相同）。新建或改完后重启后台进程。只改文件不重启，登录仍是旧口令。不要在聊天或日志里打印口令。这不是腾讯云控制台密码。步骤见下一节。

**3. 首页临时后台入口**

问：这次访客首页要不要放临时后台入口？要，还是不要。

- 要：构建访客站时设 `PUBLIC_NLG_ADMIN_DEBUG=1` 和 `PUBLIC_NLG_ADMIN_URL=https://<这次确认的后台主机>/crawler`。
- 不要：保持 `PUBLIC_NLG_ADMIN_DEBUG=0`。已经开过的，设回 `0` 后重新构建并发布才会从页面去掉。

这两个值是构建时写进页面的。只重启进程不会改首页上有没有链接。

ICP 未备案时用 IP 临时进后台：放上 `/etc/nginx/conf.d/xv-ip-temp.conf` 让 `http://<IP>/` 出首页、`/__admin/` 反代到 `127.0.0.1:8787`，并把 `ADMIN_COOKIE_SECURE` 设为 `0` 后重启后台；删掉该文件、重载 Nginx、把 `ADMIN_COOKIE_SECURE` 改回 `1` 并重启即关，首页链接本身仍靠构建时的 `PUBLIC_NLG_ADMIN_DEBUG` 开或关。

**4. 发布整份 `dist/client/`，包括 `_astro/`**

换访客构建产物时，整份 `dist/client/` 一起发布，包括 `_astro/` 里带哈希的 CSS 和 JS。已经发生过的故障是页面换了、样式文件没一起上去，CSS 请求 404，首页没有样式。不要只拷 HTML，也不要留下上一版的 `_astro/`。点赞接口仍要 Node 入口 `dist/server/entry.mjs`，不能只丢静态目录。`deploy/update.json` 里的 `update-code` 和 `rebuild-visitor` 在切换当前版本之前必须经过 `verify-client`。校验失败就不会切换。不要改配方去跳过这一步。

**5. 核对 Gitee 提交号**

生产从 `https://gitee.com/xu-yatong/New-Living-Guide.git` 的 `master` 拉取，不从请求里接收仓库地址或分支。拉取之后读出尖端提交号。调用 `update-code` 时如果带了 40 位 `git_sha`，它必须等于这个尖端，否则中止，不构建、不发布。GitHub 已经合并不代表 Gitee 上有这个提交。

**6. 重启对应服务**

换了访客产物就重启访客进程（默认 systemd 单元 `nlg-visitor`）。换了后台代码，或改了 `/etc/xv/admin.env` 的口令，就重启后台进程（默认 `nlg-admin`）。只改环境文件不重启，进程仍用旧口令。部署代理自己不在这四条配方里重启。

**7. 健康检查：CSS 必须是 200**

重启之后检查：访客首页 200；首页引用的每一个 `/_astro/*.css` 也是 200，而且类型是 CSS；`/api/likes` 200；后台 `/login` 200；未登录打开 `/crawler` 会转到 `/login`。样式不是 200 就切回上一份代码。回退不运行 `npm run restore`，也不改 `/var/lib/xv`。

签名命令的用法见 [自动部署命令](./auto-deploy.md)。AI 在替用户发出 `update-code` 或 `rebuild-visitor` 之前，仍然要先问完上面 1 到 3。

## 7. 后台怎么登录 / 怎么改密码

给人看，也给以后的 AI 看。偏好是模式 A。下面的网址用这次确认的后台主机。已确认的偏好主机是 `admin.xinshenghuozhinan.com`。`xv911.cn` 已放弃。

**登录**

1. 浏览器打开 `https://<这次确认的后台主机>/login`。已确认的偏好是 `https://admin.xinshenghuozhinan.com/login`。
2. 也可以打开 `https://<这次确认的后台主机>/crawler`。还没登录时，后台会转到登录页。
3. 输入 `/etc/xv/admin.env` 里的 `ADMIN_PASSWORD`。这是网站后台口令，不是腾讯云控制台密码，也不是 SSH 登录云服务器的密码。

**改密码**

1. 在服务器上编辑 `/etc/xv/admin.env`。不要提交 Git，不要把文件内容贴到聊天或日志。
2. 写上：
   - `ADMIN_PASSWORD`：至少 8 位。建议只用字母和数字，不要空格，也不要 `#`（`#` 会把这一行后面当成注释）。
   - `ADMIN_SESSION_SECRET`：至少 16 位，并且和口令不是同一串。改口令时换一串新的 secret，已经登录的会话会失效。
   - 站点是 HTTPS：`ADMIN_COOKIE_SECURE=1`。
3. 保存后重启后台服务。启动命令要读这个文件，例如 `node --env-file=/etc/xv/admin.env apps/admin/server.mjs`。
4. 只改文件、不重启：进程里仍是旧口令，新口令登录不上。
5. 用新口令打开登录页试一次。记录里只写「已改并已重启」，不写口令。

## 8. 禁止事项

- 不把仓库的 `data/*.json`、演示数据或旧快照覆盖到现有生产数据；不对数据目录做代码同步或带删除的镜像。
- 不把生产 JSON 原文件、候选、审计、备份或密钥提交 Git、放公共目录或打包成访客可下载文件。构建只渲染已发布条目所需内容。
- 不在访客域名下反代后台，不公开应用端口 `4321` / `8787` / `8790`。这次没有明确回答「要」，就不开启首页后台调试链接。
- 不绕过代码 PR 和人工合并，不把文档或已记录的域名偏好当成部署、改 DNS、恢复数据或迁移的授权。不在聊天或日志里打印后台口令或 `DEPLOY_HMAC_SECRET`。
- 不提供未签名的部署网址，也不提供能执行任意命令的接口。部署请求不能带脚本、分支或仓库地址。
