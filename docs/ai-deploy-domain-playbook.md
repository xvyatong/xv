# 新生活指南：给部署 AI 的域名上线手册

这是以后在**用户自己的服务器**上线时执行的手册，不是上线授权。日常运维从 [AI 项目手册](./ai-project-handbook.md) 开始。项目目前偏好模式 A（一个域名）。已确认的主机是访客 `www.xinshenghuozhinan.com`，后台 `admin.xinshenghuozhinan.com`。`xv911.cn` 已放弃，[双域名配置详解](./xv911-domain-setup.md) 只是历史记录。签名部署命令见 [自动部署命令](./auto-deploy.md)。即使已有偏好，也必须先完成下面的「每次重新部署前必问」，再按第 1 步记下答案，不能据此自动改 DNS、合并或上线。ICP 尚未备案，不要把内地公网切到这些主机。Try Live 是模拟环境，不是生产服务器。

## 每次重新部署前必问

每一次部署、重新部署或更新都要问。包括只拉代码、只重新构建访客站、只重启后台，也包括替用户调用 `update-code` 或 `rebuild-visitor`。偏好、上次的选择、本文里的「当前偏好」都不是这一次的授权。下面的问题都有回答并记下来之前，不改 DNS、Nginx、证书、环境变量，也不构建、不重启。不要把口令或部署签名密钥写进对话、日志、Git 或构建参数。

**1. 模式 A 的主机名，每次都问**

问用户：这次访客的完整主机名、后台的完整主机名各是什么？裸域要不要跳到 `www`？两个服务放在哪台服务器？

当前偏好只供对照，不能代替这次的回答：**模式 A**。已确认的主机是访客 `www.xinshenghuozhinan.com`，后台 `admin.xinshenghuozhinan.com`。裸域是否跳到 `www` 每次仍要问。`xv911.cn` 已放弃。中文域名 `www.新生活指南.com`（Punycode `www.xn--6krx87am3bywltik.com`）不是现网访客站。ICP 尚未备案，记下主机名之后仍不要切换内地公网，直到接入商确认备案允许。

**2. 后台口令：新建，还是确认要改**

问用户：这次是新建口令，沿用服务器上现有的口令，还是要改口令？

口令在 `/etc/xv/admin.env` 的 `ADMIN_PASSWORD`（至少 8 位）。同一文件里的 `ADMIN_SESSION_SECRET` 是另一串（至少 16 位，不能和口令相同）。新建或改完后必须重启后台进程，否则进程仍用启动时的旧口令。不要在聊天或日志里打印口令。步骤见下文「后台怎么登录 / 怎么改密码」。这不是腾讯云控制台密码。

**3. 首页要不要临时后台入口**

问用户：这次访客首页底部要不要放临时后台入口？要，还是不要。

- 要：构建访客站时设 `PUBLIC_NLG_ADMIN_DEBUG=1` 和 `PUBLIC_NLG_ADMIN_URL=https://<这次确认的后台主机>/crawler`。已确认的偏好主机是 `admin.xinshenghuozhinan.com`，仍以这次的回答为准。`xv911.cn` 已放弃。
- 不要：保持 `PUBLIC_NLG_ADMIN_DEBUG=0`，不要设成 `1`。以前开过的，设回 `0` 后重新构建并发布，链接才会从页面上消失。

这两个变量在构建时写进页面。只重启进程不会加上或去掉首页链接。

**4. 发布整份 `dist/client/`，包括 `_astro/`**

切换访客构建产物时，整份 `dist/client/` 一起换上，里面的 `_astro/`（带哈希的 CSS 和 JS）不能漏。已经发生过的故障是 HTML 换了、`_astro/` 里的样式没一起发布，浏览器请求 CSS 得到 404，首页没有样式。不要只拷 HTML，也不要留下上一版的 `_astro/`。点赞仍靠 Node 入口 `dist/server/entry.mjs`，不能把站点做成只有静态目录。签名命令的配方在切换版本前强制做这次校验，不能从请求里关掉。

**5. 核对 Gitee 提交号**

从 `https://gitee.com/xu-yatong/New-Living-Guide.git` 的 `master` 拉取。拉取后把尖端提交号记进本次记录。`update-code` 可以带 40 位 `git_sha`，必须和刚拉到的尖端一致，否则命令失败且不发布。GitHub 合并不代表 Gitee 已有这个提交。

**6. 重启服务**

发布访客站后重启访客进程。后台代码或口令变了就重启后台进程。健康检查通过之前，不要把这次算完成。

**7. 健康检查时 CSS 必须是 200**

本机打开访客首页，确认 200，再打开首页引用的 `/_astro/*.css`，确认 200 且类型是 CSS。同时看 `/api/likes`、后台 `/login`，以及未登录的 `/crawler` 会转到 `/login`。任何一项失败就切回上一份代码，不回滚 `/var/lib/xv`。

## 后台怎么登录 / 怎么改密码

给人看，也给以后的 AI 看。偏好是模式 A。下面的网址用这次确认的后台主机。已确认的偏好主机是 `admin.xinshenghuozhinan.com`。`xv911.cn` 已放弃。

**登录**

1. 浏览器打开 `https://<这次确认的后台主机>/login`。已确认的偏好是 `https://admin.xinshenghuozhinan.com/login`。
2. 也可以打开 `https://<这次确认的后台主机>/crawler`。还没登录时会转到登录页。
3. 输入 `/etc/xv/admin.env` 里的 `ADMIN_PASSWORD`。这是网站后台口令，不是腾讯云控制台里的「重置密码」，也不是 SSH 登录云服务器的密码。

**改密码**

1. 在服务器上编辑 `/etc/xv/admin.env`。不要提交 Git，不要把内容贴到聊天或日志。
2. 写上这三项：
   - `ADMIN_PASSWORD`：至少 8 位。建议只用字母和数字，不要空格，也不要 `#`（`#` 会把这一行后面当成注释）。
   - `ADMIN_SESSION_SECRET`：至少 16 位，并且和口令不是同一串。改口令时换一串新的 secret，已经登录的会话会失效。
   - 站点走 HTTPS 时：`ADMIN_COOKIE_SECURE=1`。代码只把值正好是 `1` 当成开启。
3. 保存后重启后台服务。启动要读这个文件，例如 `node --env-file=/etc/xv/admin.env apps/admin/server.mjs`。
4. 只改文件、不重启：登录用的仍是旧口令。
5. 用新口令打开登录页试一次。记录里只写「已改并已重启」，不写口令。

## 1. 必须先问用户并记录选择

上一节的问题都问过之后，再把映射写进本次部署记录，并复述给用户确认。域名可以这样问：「这次沿用模式 A。请确认访客完整主机名、后台完整主机名、裸域要不要跳到 `www`，以及两个服务放在哪台服务器。已确认的偏好是访客 `www.xinshenghuozhinan.com`、后台 `admin.xinshenghuozhinan.com`。`xv911.cn` 已放弃。」

- **A（当前偏好）：** 一个注册域名。已确认的访客主机是 `www.xinshenghuozhinan.com`。若这次回答要裸域，把 `xinshenghuozhinan.com` 跳到这个访客主机。后台是 `admin.xinshenghuozhinan.com/crawler`（登录页 `/login`）。每次部署仍以这次的回答为准。
- **B：** 已放弃。不要为 `xv911.cn` 新建 DNS、证书或站点。历史对照见 [已废弃的双域名记录](./xv911-domain-setup.md)。

在修改 DNS、Nginx、Astro 配置或环境变量**之前**，在本次部署记录中填完下面内容，并将映射复述给用户确认。不要记录口令或令牌。没有选定模式、确定主机名或目标不一致：停在只读检查。

```text
模式：A / B
访客主机名（完整主机名；若用户改选中文域名，再另记 ASCII 名）：
后台主机名（完整主机名）：
访客跳转别名（没有就填无）：
访客服务器（地区 / 接入商 / DNS 目标）：
后台服务器（地区 / 接入商 / DNS 目标）：
后台口令：新建 / 沿用 / 修改（不写口令；写明改完后是否已重启后台进程）
首页临时后台入口：要 / 不要（要则记下 PUBLIC_NLG_ADMIN_URL 的主机，不写口令）
生产代码来源（Gitee master）及拉取后核对的提交号：
内容数据位置：后台写入路径 / 访客构建与运行时读取路径 / 同步方式
访客发布是否包含完整 dist/client/ 及其中的 _astro/：
已重启的进程（访客 / 后台）：
健康检查：首页 CSS 是否 HTTP 200：
```

## 2. 上线前检查版本、备案和保留数据

1. **代码：** 核实要部署的提交已包含合并后的 [PR #6](https://github.com/xvyatong/xv/pull/6) 或等效代码：有 `apps/admin/server.mjs`、已鉴权的 `/crawler`、审核后写 `published` 的流程，并通过测试。若生产从 Gitee 拉代码，检查 Gitee 目标分支确实已经同步；GitHub 合并不代表 Gitee 已同步。如果目标版本不具备这些功能，报告缺失，不用试用版替代，也不要自行合并或改生产分支。
2. **地域和备案：** 问「访客和后台分别在哪个地区部署？若使用中国内地服务器公网对外服务，接入商是否已经确认对应域名的 ICP 备案或接入要求？」若没确认，先准备本地配置、测试，暂不切换相关域名的公网流量。模式 A 把后台放在同一主域的子域名上。2026-12-16 用户说明备案尚未就绪，所以现在不要切换内地公网。子域名是否一并覆盖，以接入商的答复为准。参考[接入商备案说明](https://help.aliyun.com/zh/icp-filing/basic-icp-service/user-guide/icp-filing-server-access-information-check)。
3. **现状：** 记录两个 DNS 区域将改动的旧记录及 TTL、旧 Nginx 配置、当前版本和持久化路径。确认能备份并恢复现有 `entries.json`、点赞数据及旧配置；**已有生产条目时，绝不能用仓库样本覆盖它**。只有确认为首次部署、没有生产条目时，才用仓库内容初始化。

## 3. 按已选模式准备 DNS 与 Nginx 映射

| 模式 | DNS 记录 | Nginx 的 `443 ssl` 主机与目标 |
|---|---|---|
| A：单域名 | 确认的访客 `@` 或 `www` 指向访客服务器；同一 DNS 区域的 `admin`（或用户选的名字）指向后台服务器。只有用户确认了访客别名才新增它的记录，指向负责访客跳转的服务器。 | 访客主机 → `http://127.0.0.1:4321`；后台子域名 → `http://127.0.0.1:8787`；可选访客别名只能跳转到访客主机并保留路径。 |
| B：双域名（已放弃） | 不要新建。历史做法是访客域与 `xv911.cn` 各一条记录。 | 不要为 `xv911.cn` 新增 `server` 块。 |

`A` 填对应服务器的公网 IPv4；仅当 IPv6、Nginx 和防火墙都可用时加 `AAAA`。`www` 和后台子域也可用接入平台指定的 `CNAME`，同一主机名不要混用 `CNAME` 和 `A`/`AAAA`；裸域默认用 `A`/`AAAA`。当前访客主机 `www.xinshenghuozhinan.com` 已经是 ASCII，不要改成中文域名的 Punycode。只有用户这次改选了国际化域名，才在 DNS、证书或 Nginx 需要 ASCII 时使用 Punycode。不要把访客 `CNAME` 指到后台域名。

证书必须覆盖每个实际使用的完整主机名；如果 HTTPS 裸域只负责跳转，也要证书。通配符证书不覆盖它前面的裸域。按接入商要求完成证书验证并配置续期。每个反代块用 `location /`、相应的 `proxy_pass`（端口后不加路径）、`proxy_set_header Host $host;` 和 `proxy_set_header X-Forwarded-Proto $scheme;`。保留证书验证需要的 HTTP 路由，其余 HTTP 请求转到该主机的 HTTPS。仅用明确的 `server_name`，不要把后台当默认站点；**禁止在访客域名下把 `/admin` 或 `/crawler` 转给后台**。

## 4. 配置并启动两个本机进程

使用项目 `package.json` 要求的 Node.js，在新发布目录运行 `npm ci`、构建和验证，不就地覆盖运行中的 `dist/`。正式环境用两个服务、两个系统用户，有条件可用 `systemd` 保持运行；不要把 `4321` 或 `8787` 开到公网。以下路径是示例，实际用第 1 步记录的值。只把秘密注入后台服务，不给访客构建。

| 项目 | 访客 Astro Node | `apps/admin` 后台 |
|---|---|---|
| 入口与监听 | `HOST=127.0.0.1 PORT=4321 node dist/server/entry.mjs`。先 `npm run build`；使用 Node 产物才能保留 `/api/likes/`。 | `node --env-file=/etc/xv/admin.env apps/admin/server.mjs`；`ADMIN_HOST=127.0.0.1`，`ADMIN_PORT=8787`。 |
| 域名和调试 | 构建前把 `astro.config.mjs` 的 `site` 设成 `https://<这次确认的访客主机名>`（当前偏好 `https://www.xinshenghuozhinan.com`）。首页入口以这次的「要 / 不要」为准，不能沿用上次。要：构建时设 `PUBLIC_NLG_ADMIN_DEBUG=1` 和 `PUBLIC_NLG_ADMIN_URL=https://<这次确认的后台主机名>/crawler`。不要：`PUBLIC_NLG_ADMIN_DEBUG=0`。改这一项必须重新构建并发布整份 `dist/client/`（含 `_astro/`），只重启不会变。 | `ADMIN_PASSWORD`（至少 8 位）和另一串 `ADMIN_SESSION_SECRET`（至少 16 位）写在 `/etc/xv/admin.env`，不进 Git、不发给访客、不打印。新建或修改后重启后台进程。正式 HTTPS 设 `ADMIN_COOKIE_SECURE=1`。 |
| 持久化数据 | 构建和 Node 运行时都设外置绝对路径 `NLG_ENTRIES_PATH`、`NLG_LIKES_PATH`。内容只读；点赞文件单独可写。 | 设 `NODE_ENV=production`（或 `NLG_REQUIRE_EXTERNAL_DATA=1`）。`NLG_ENTRIES_PATH` 指向内容主文件并允许后台写；同时设置外置绝对路径 `NLG_CRAWLER_PATH`、`NLG_AUDIT_PATH`、`NLG_BACKUPS_PATH`，不放 Web 根目录。 |

同机时，两个进程对同一份 `NLG_ENTRIES_PATH` 分别有写／只读权限，并确认后台原子替换文件后访客仍可读。分机时，同名路径并不共享数据：使用批准的私有共享存储，或把后台的已收录内容同步成访客可读的快照；不要同步后台候选、配置、会话或密钥。后台登录 Cookie 只属于后台主机；访客仅使用同域的点赞 API，临时链接只是页面跳转，不需要给管理 API 开 CORS。

## 5. 更新或重新部署，不覆盖生产数据

代码发布目录和数据目录分开。用 [真实数据路径表](./ai-project-handbook.md#3-确认真数据位置) 核对 `NLG_ENTRIES_PATH`、`NLG_LIKES_PATH`、`NLG_CRAWLER_PATH`、`NLG_AUDIT_PATH`、`NLG_BACKUPS_PATH` 和后台密钥位置；常见路径是 `/var/lib/xv/` 和 `/etc/xv/admin.env`，以服务器现有配置为准。生产数据不在 Git 工作树、构建产物或 Web 根目录里。

更新或回退代码前，先做[每次重新部署前必问](#每次重新部署前必问)（主机名、口令、首页入口、整份 `dist/client/`、Gitee 提交号、重启、CSS 健康检查），再按 [无覆盖更新检查表](./ai-project-handbook.md#4-无覆盖更新检查表) 核实真实文件和备份、准备独立发布目录、用已确认的内容路径构建并保留原进程的数据配置。发布访客站时带上整份 `dist/client/`，包括 `_astro/`。签名命令由 [自动部署命令](./auto-deploy.md) 执行这几步；它不会覆盖 `/var/lib/xv`。`data/*.json` 是首次安装种子或本地样例；**即使找不到预期的生产文件，也不能用它填补或覆盖**。先查路径和挂载。回退代码时不回退数据。改了 `/etc/xv/admin.env` 的口令后要重启后台进程。健康检查要看到首页 CSS 返回 200，不能只看 HTML。

## 6. 验证，再切换公网流量

1. 在本机检查两个服务：访客首页和 `/api/likes/` 可读；后台未登录访问 `/crawler` 应跳到 `/login`。运行 `nginx -t`，确认 `server_name`、转发端口、证书名正确；不让陌生主机名落到后台。
2. 按部署授权实施已确认的 DNS、证书与 Nginx 变更。用 `dig` 查各主机的 `A`/`AAAA`（若用别名也查 `CNAME`），再打开正式 HTTPS 地址核对：访客首页正常且样式在（`_astro/` 里的 CSS 不是 404），访客域名的 `/crawler` 不进后台；后台域名无证书警告且必须登录。按这次对首页入口的回答核对有没有临时链接。外部不能直接访问 `4321`/`8787`。
3. 核对待审不会出现在访客站；用测试环境或明确批准的试用条目验证收录。**确认收录只写共享 JSON 的 `published`**；同机用同一份文件、分机先同步，然后重新构建并发布访客站。它不会自动部署，也不需要导出或另开内容 PR。
4. 记录最终主机、版本、DNS/配置变更、数据路径、验证结果和回退点，不记录秘密。如验收失败，恢复先前的 DNS/Nginx/应用版本；不要为回退代码覆盖用户新收录的生产数据。
