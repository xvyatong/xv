# 新生活指南：访客站和管理站的双域名配置

**已废弃（2026-12-16）。** 用户决定放弃 `xv911.cn`，改用模式 A。不要按本文新增 DNS、证书或 Nginx。下文只作历史对照。

当前偏好见 [部署手册](./ai-deploy-domain-playbook.md)。已确认的主机是访客 `www.xinshenghuozhinan.com`，后台 `admin.xinshenghuozhinan.com`。每次部署仍要问确切主机名、后台口令和首页临时入口。ICP 尚未备案，不要据此切换内地公网。登录和改口令见 [项目手册](./ai-project-handbook.md#7-后台怎么登录--怎么改密码)。

以下是已放弃的模式 B 记录。

访客和站主用不同域名。可以用同一台服务器、由 Nginx 按域名分流，也可以让两个域名各指向自己的服务器。

| 访问地址 | 用途 | 服务器里由谁接收 |
|---|---|---|
| `https://www.xinshenghuozhinan.com/` | 访客站的唯一主地址 | Astro 构建产物，由访客服务器上 `127.0.0.1:4321` 的 Astro Node 进程提供页面和点赞接口 |
| `https://xv911.cn/crawler` | 站主专用的爬虫工作台 | 管理服务器上 `127.0.0.1:8787` 的 `apps/admin/server.mjs`；必须登录 |

`xv911.cn` 整个域名只给后台，不跳转到访客站；不必另设 `admin.xv911.cn`。如将来确实需要该别名，可在配置证书后跳转到管理主域名 `xv911.cn`，不要把它变成第二个登录入口。

两个域名已确认；服务器地域与备案仍待选定。

**版本基线：** [代码 PR #6](https://github.com/xvyatong/xv/pull/6) 已合并并同步；GitHub 和 Gitee 的 `master` 均已核实包含 `3574a7af2fc282f358d08f70b8f1877b27442c92`，包括生产数据路径校验。Try Live 是本地模拟演示，不是上述域名的部署。本次没有改 DNS、证书或生产服务。

## 1. 先选服务器地域，确认备案

你目前还没有 ICP 备案。如果用**中国内地**的服务器公开提供网站，先通过实际接入商办理备案，获批后再对外开放。两个域名要分别按实际用途、服务器地域和接入商确认；不要假设访客站办完了就覆盖后台的另一个域名。购买域名、改用子域名或开启 HTTPS 都不能代替备案。若选**中国香港或海外**节点，通常没有内地源站的 ICP 备案要求；是否涉及公安联网备案等其他要求，仍向接入商核实。见 [接入与服务器备案说明](https://help.aliyun.com/zh/icp-filing/basic-icp-service/user-guide/icp-filing-server-access-information-check)。

## 2. 添加 DNS 记录

在两个域名各自的 DNS 控制台里填记录。访客域是拼音 `xinshenghuozhinan.com`，主机名 `www.xinshenghuozhinan.com` 本身就是 ASCII。中文域名 `新生活指南.com`（Punycode `xn--6krx87am3bywltik.com`）不是现网访客站。不要给它配 DNS、证书或 Nginx，除非用户在「每次重新部署前必问」里明确改选。

| 在哪个域名下 | 主机记录 | 记录类型和记录值 |
|---|---|---|
| `xinshenghuozhinan.com` | `www` | `A` 填访客服务器公网 IPv4，或 `CNAME` 填访客托管平台指定的域名 |
| `xv911.cn` | `@`（裸域） | `A` 填管理服务器公网 IPv4 |

同机时两条 `A` 可以填同一个 IP。只有服务器的公网 IPv6、Nginx 和防火墙都已配置好时，才另加 `AAAA`。`CNAME` 只填域名，不填 `https://`、端口或 `/crawler`，同一名字不要同时设 `CNAME` 和 `A`/`AAAA`。裸域一般用 `A`/`AAAA`；若托管平台明确支持裸域 `ALIAS` 或 CNAME 扁平化，可按该平台指示配置。不要把访客入口的 `CNAME` 指到管理域名。

## 3. 在服务器运行两个进程

服务器用项目要求的 Node.js 版本（`>=22.23.4`），在项目目录运行 `npm ci`。建议用两个独立的 `systemd` 服务和系统用户运行，开机自启。两个应用端口只监听本机，由 Nginx 对外接收 HTTP/HTTPS，不要在云防火墙开放 `4321` 或 `8787`。

**管理站**：在服务器本地准备 `/etc/xv/admin.env`，限制为管理进程和运维可读。必填 `ADMIN_PASSWORD`（至少 8 位，实际用长随机口令）和 `ADMIN_SESSION_SECRET`（至少 16 位，且和口令不同）。不要用示例值，不要提交 Git，不要把口令打印到聊天或日志。这不是腾讯云控制台密码。新建或修改后必须重启管理进程，只改文件不会换成新口令。再配置：

```dotenv
NODE_ENV=production
ADMIN_HOST=127.0.0.1
ADMIN_PORT=8787
ADMIN_COOKIE_SECURE=1
NLG_ENTRIES_PATH=/var/lib/xv/content/entries.json
NLG_CRAWLER_PATH=/var/lib/xv/admin/crawler.json
NLG_AUDIT_PATH=/var/lib/xv/admin/audit.log
NLG_BACKUPS_PATH=/var/lib/xv/admin/backups
```

使用正式 HTTPS 时开启 `ADMIN_COOKIE_SECURE=1`。在项目工作目录用 `node --env-file=/etc/xv/admin.env apps/admin/server.mjs` 启动。内置来源不需要令牌；如需读取自有或获许可的通用订阅，再通过 `NLG_CRAWLER_ALLOWED_HOSTS` 配置精确主机名。

**访客站**：上线前把 `astro.config.mjs` 的 `site`（目前是 `https://xvyatong.github.io`）改为 `https://www.xinshenghuozhinan.com`。首页临时入口以这次的回答为准。下面是回答「不要」时的构建：

```bash
NLG_ENTRIES_PATH=/var/lib/xv/content/entries.json \
  NLG_LIKES_PATH=/var/lib/xv/likes/likes.json \
  PUBLIC_NLG_ADMIN_DEBUG=0 npm run build
HOST=127.0.0.1 PORT=4321 \
  NLG_ENTRIES_PATH=/var/lib/xv/content/entries.json \
  NLG_LIKES_PATH=/var/lib/xv/likes/likes.json \
  node dist/server/entry.mjs
```

页面是预先生成的，但本仓有动态 `/api/likes/`，所以这里用 Astro 的 Node 产物提供页面和点赞。不要只把 `dist/client/` 当完整站点发布，否则点赞没有后端。无需另起点赞进程。用 Node 提供页面时，仍要带上整份 `dist/client/`，包括 `_astro/`。只更新 HTML、漏掉 `_astro/` 里的 CSS，首页会样式 404。这是近期现网出过的故障。

首次部署把已有 `data/entries.json` 初始化到内容路径，**之后升级不要用仓库样本覆盖这份文件**。同机时，管理进程写这份 JSON，访客构建和访客进程只读；若用组权限，让共享目录继承只读组（目录设 setgid），确保管理进程原子替换文件后访客仍能读。分开部署时，同样的文件路径不代表数据自动共享：要么从管理服务器经私有通道同步一份已收录内容的 JSON 到访客服务器，再重新构建；要么让两边通过受限存储读取同一份内容。不要把候选、日志、备份或管理环境文件同步到访客站或放进 Web 根目录。点赞文件由访客进程单独写。

## 4. 在 Nginx 配置两个域名和 HTTPS

给 `xv911.cn` 和 `www.xinshenghuozhinan.com` 各配受信任的证书，并设置自动续期。同机也可以用一张同时覆盖两者的证书；分开部署时建议分别签发。仅有 `*.xv911.cn` 的证书**不**包含后台裸域 `xv911.cn`。签发时按接入商要求选择验证方式；需要验证但还不能对外开 HTTP 时，可了解 DNS 验证，签证书本身不等于允许上线。

Nginx 按下表配 `server` 块；同机建两个站点，分机则各配各的：

| `listen` / `server_name` | 处理方式 |
|---|---|
| `80`，各自的明确域名 | 验证证书需要的路由按签发方式保留；其余请求转到**同一域名**的 HTTPS 地址 |
| `443 ssl`，`www.xinshenghuozhinan.com` | 在 `location /` 使用 `proxy_pass http://127.0.0.1:4321;` |
| `443 ssl`，`xv911.cn` | 在 `location /` 使用 `proxy_pass http://127.0.0.1:8787;`，保留 `/crawler`、`/login` 等原路径 |

两个反代的 `location` 都设 `proxy_set_header Host $host;` 和 `proxy_set_header X-Forwarded-Proto $scheme;`。不要把管理站设成默认站点；未配置的域名不应进入管理进程。**不要在访客域名下把 `/admin` 或 `/crawler` 转给管理站。** 管理域名使用应用登录；条件允许时，可再用 VPN 或来源 IP 白名单限制谁能访问。修改后先用 `nginx -t` 检查，再按服务器的方式重载 Nginx。如果添加了 `AAAA`，也要启用对应的 IPv6 监听并验证 HTTPS。

访客页面调用的是访客同域的 `/api/likes/`，不会从浏览器调用管理 API。管理登录 Cookie 不设 `Domain`，只发回 `xv911.cn`，也不需要和访客站共享。临时调试链接只是浏览器跳转，不需要给管理 API 开跨域访问（CORS）。

## 5. 验收和日常更新

1. 查 `www.xinshenghuozhinan.com` 和 `xv911.cn` 是否解析到预期地址。打开访客首页以及 `https://xv911.cn/crawler`，确认 HTTPS 正常、首页样式在（`_astro/` 的 CSS 不是 404）、后台先出现登录页，且 `xv911.cn` 不跳到访客站。访客域名上的 `/crawler` 应返回 404；访客页面和 `/api/likes/` 正常。
2. 历史做法是从收藏夹打开 `https://xv911.cn/login`。不要再这样做。现在的偏好是 `https://admin.xinshenghuozhinan.com/login`。每次重新部署都要先问首页要不要临时入口。回答「要」时，构建访客站设 `PUBLIC_NLG_ADMIN_DEBUG=1` 和 `PUBLIC_NLG_ADMIN_URL=https://<这次的后台主机>/crawler`。回答「不要」则 `PUBLIC_NLG_ADMIN_DEBUG=0`，重新构建并发布整份 `dist/client/`（含 `_astro/`）后链接消失。只重启进程不会改掉已经构建进页面的链接。
3. 管理后台点「确认收录」立即向管理站的内容 JSON 写入 `published`；候选和驳回项不上访客站。同机用共享文件、分机先同步；确保访客构建的 `NLG_ENTRIES_PATH` 指向最新内容，重新构建并发布后才会显示。收录不会自动部署，也不需要导出或另开内容 PR。
