# 新生活指南：给部署 AI 的域名上线手册

这是以后在**用户自己的服务器**上线时执行的手册，不是上线授权。日常运维从 [AI 项目手册](./ai-project-handbook.md) 开始。项目目前偏好模式 B，见[双域名配置详解](./xv911-domain-setup.md)。即使已有偏好，也必须完成第 1 步，不能据此自动改 DNS、合并或上线。Try Live 是模拟环境，不是生产服务器。

## 1. 必须先问用户并记录选择

先问：「这次用 **A 单域名**（访客用裸域或 `www`，后台用 `admin.` 子域名），还是 **B 双域名**（当前偏好：访客 `www.新生活指南.com`，后台 `xv911.cn`）？请确认两个完整主机名、访客是否需要裸域跳转，以及两个服务要放在哪台服务器。」

- **A：** 假设基础域为 `example.com`。访客主机只能选定一个，例如 `www.example.com`；如果用户也要 `example.com`，把它跳到访客主机。也可反过来，裸域做访客主机，`www` 只跳转。后台是另一个名字，例如 `admin.example.com/crawler`。
- **B：** 当前约定是访客 `https://www.新生活指南.com/`；后台 `https://xv911.cn/crawler`。`xv911.cn` 整个域名只给后台，不能跳到访客站。`admin.xv911.cn`、`www.xv911.cn` 和访客裸域不默认创建。

在修改 DNS、Nginx、Astro 配置或环境变量**之前**，在本次部署记录中填完下面内容，并将映射复述给用户确认。不要记录口令或令牌。没有选定模式、确定主机名或目标不一致：停在只读检查。

```text
模式：A / B
访客主机名（显示名 / ASCII 名）：
后台主机名（显示名 / ASCII 名）：
访客跳转别名（没有就填无）：
访客服务器（地区 / 接入商 / DNS 目标）：
后台服务器（地区 / 接入商 / DNS 目标）：
生产代码来源（Gitee / GitHub / 已批准的构建产物）及提交：
内容数据位置：后台写入路径 / 访客构建与运行时读取路径 / 同步方式
```

## 2. 上线前检查版本、备案和保留数据

1. **代码：** 核实要部署的提交已包含合并后的 [PR #6](https://github.com/xvyatong/xv/pull/6) 或等效代码：有 `apps/admin/server.mjs`、已鉴权的 `/crawler`、审核后写 `published` 的流程，并通过测试。若生产从 Gitee 拉代码，检查 Gitee 目标分支确实已经同步；GitHub 合并不代表 Gitee 已同步。如果目标版本不具备这些功能，报告缺失，不用试用版替代，也不要自行合并或改生产分支。
2. **地域和备案：** 问「访客和后台分别在哪个地区部署？若使用中国内地服务器公网对外服务，接入商是否已经确认对应域名的 ICP 备案或接入要求？」若没确认，先准备本地配置、测试，暂不切换相关域名的公网流量；不把一个域名的确认套用到另一个。参考[接入商备案说明](https://help.aliyun.com/zh/icp-filing/basic-icp-service/user-guide/icp-filing-server-access-information-check)。
3. **现状：** 记录两个 DNS 区域将改动的旧记录及 TTL、旧 Nginx 配置、当前版本和持久化路径。确认能备份并恢复现有 `entries.json`、点赞数据及旧配置；**已有生产条目时，绝不能用仓库样本覆盖它**。只有确认为首次部署、没有生产条目时，才用仓库内容初始化。

## 3. 按已选模式准备 DNS 与 Nginx 映射

| 模式 | DNS 记录 | Nginx 的 `443 ssl` 主机与目标 |
|---|---|---|
| A：单域名 | 确认的访客 `@` 或 `www` 指向访客服务器；同一 DNS 区域的 `admin`（或用户选的名字）指向后台服务器。只有用户确认了访客别名才新增它的记录，指向负责访客跳转的服务器。 | 访客主机 → `http://127.0.0.1:4321`；后台子域名 → `http://127.0.0.1:8787`；可选访客别名只能跳转到访客主机并保留路径。 |
| B：双域名 | 在 `新生活指南.com` 的 DNS 区域设 `www` 指向访客服务器；在 `xv911.cn` 的 DNS 区域设 `@` 指向后台服务器。 | `server_name www.xn--6krx87am3bywltik.com` → `http://127.0.0.1:4321`；`server_name xv911.cn` → `http://127.0.0.1:8787`。同机用独立 `server` 块，分机则由各自 Nginx 代理本机进程。 |

`A` 填对应服务器的公网 IPv4；仅当 IPv6、Nginx 和防火墙都可用时加 `AAAA`。`www` 和后台子域也可用接入平台指定的 `CNAME`，同一主机名不要混用 `CNAME` 和 `A`/`AAAA`；裸域默认用 `A`/`AAAA`。国际化域名在 DNS、证书控制台或 Nginx 需要 ASCII 时使用 Punycode。不要把访客 `CNAME` 指到后台域名。

证书必须覆盖每个实际使用的完整主机名；如果 HTTPS 裸域只负责跳转，也要证书。通配符证书不覆盖它前面的裸域。按接入商要求完成证书验证并配置续期。每个反代块用 `location /`、相应的 `proxy_pass`（端口后不加路径）、`proxy_set_header Host $host;` 和 `proxy_set_header X-Forwarded-Proto $scheme;`。保留证书验证需要的 HTTP 路由，其余 HTTP 请求转到该主机的 HTTPS。仅用明确的 `server_name`，不要把后台当默认站点；**禁止在访客域名下把 `/admin` 或 `/crawler` 转给后台**。

## 4. 配置并启动两个本机进程

使用项目 `package.json` 要求的 Node.js，在新发布目录运行 `npm ci`、构建和验证，不就地覆盖运行中的 `dist/`。正式环境用两个服务、两个系统用户，有条件可用 `systemd` 保持运行；不要把 `4321` 或 `8787` 开到公网。以下路径是示例，实际用第 1 步记录的值。只把秘密注入后台服务，不给访客构建。

| 项目 | 访客 Astro Node | `apps/admin` 后台 |
|---|---|---|
| 入口与监听 | `HOST=127.0.0.1 PORT=4321 node dist/server/entry.mjs`。先 `npm run build`；使用 Node 产物才能保留 `/api/likes/`。 | `node --env-file=/etc/xv/admin.env apps/admin/server.mjs`；`ADMIN_HOST=127.0.0.1`，`ADMIN_PORT=8787`。 |
| 域名和调试 | 构建前把 `astro.config.mjs` 的 `site` 设成 `https://<访客主机名>`。`PUBLIC_NLG_ADMIN_DEBUG=0`（默认），普通发布不要挂后台链接。确要临时入口时，由用户确认后在**构建时**设 `PUBLIC_NLG_ADMIN_DEBUG=1` 和 `PUBLIC_NLG_ADMIN_URL=https://<后台主机名>/crawler`。A 例：`https://admin.example.com/crawler`；B：`https://xv911.cn/crawler`。关闭后重新构建才会移除链接。 | 必填 `ADMIN_PASSWORD` 和独立的 `ADMIN_SESSION_SECRET`；从受保护的本机环境文件或密钥存储读取，不进 Git、不发给访客、不打印。正式 HTTPS 设 `ADMIN_COOKIE_SECURE=1`，这是本项目的实际 Cookie 开关名。 |
| 持久化数据 | 构建和 Node 运行时都设外置绝对路径 `NLG_ENTRIES_PATH`、`NLG_LIKES_PATH`。内容只读；点赞文件单独可写。 | 设 `NODE_ENV=production`（或 `NLG_REQUIRE_EXTERNAL_DATA=1`）。`NLG_ENTRIES_PATH` 指向内容主文件并允许后台写；同时设置外置绝对路径 `NLG_CRAWLER_PATH`、`NLG_AUDIT_PATH`、`NLG_BACKUPS_PATH`，不放 Web 根目录。 |

同机时，两个进程对同一份 `NLG_ENTRIES_PATH` 分别有写／只读权限，并确认后台原子替换文件后访客仍可读。分机时，同名路径并不共享数据：使用批准的私有共享存储，或把后台的已收录内容同步成访客可读的快照；不要同步后台候选、配置、会话或密钥。后台登录 Cookie 只属于后台主机；访客仅使用同域的点赞 API，临时链接只是页面跳转，不需要给管理 API 开 CORS。

## 5. 更新或重新部署，不覆盖生产数据

代码发布目录和数据目录分开。用 [真实数据路径表](./ai-project-handbook.md#3-确认真数据位置) 核对 `NLG_ENTRIES_PATH`、`NLG_LIKES_PATH`、`NLG_CRAWLER_PATH`、`NLG_AUDIT_PATH`、`NLG_BACKUPS_PATH` 和后台密钥位置；常见路径是 `/var/lib/xv/` 和 `/etc/xv/admin.env`，以服务器现有配置为准。生产数据不在 Git 工作树、构建产物或 Web 根目录里。

更新或回退代码前，按 [无覆盖更新检查表](./ai-project-handbook.md#4-无覆盖更新检查表) 核实真实文件和备份、准备独立发布目录、用已确认的内容路径构建并保留原进程的数据配置。`data/*.json` 是首次安装种子或本地样例；**即使找不到预期的生产文件，也不能用它填补或覆盖**。先查路径和挂载。回退代码时不回退数据。

## 6. 验证，再切换公网流量

1. 在本机检查两个服务：访客首页和 `/api/likes/` 可读；后台未登录访问 `/crawler` 应跳到 `/login`。运行 `nginx -t`，确认 `server_name`、转发端口、证书名正确；不让陌生主机名落到后台。
2. 按部署授权实施已确认的 DNS、证书与 Nginx 变更。用 `dig` 查各主机的 `A`/`AAAA`（若用别名也查 `CNAME`），再打开正式 HTTPS 地址核对：访客首页正常，访客域名的 `/crawler` 不进后台；后台域名无证书警告且必须登录。验证默认构建没有调试链接、外部不能直接访问 `4321`/`8787`。
3. 核对待审不会出现在访客站；用测试环境或明确批准的试用条目验证收录。**确认收录只写共享 JSON 的 `published`**；同机用同一份文件、分机先同步，然后重新构建并发布访客站。它不会自动部署，也不需要导出或另开内容 PR。
4. 记录最终主机、版本、DNS/配置变更、数据路径、验证结果和回退点，不记录秘密。如验收失败，恢复先前的 DNS/Nginx/应用版本；不要为回退代码覆盖用户新收录的生产数据。
