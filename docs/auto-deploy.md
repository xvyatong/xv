# 自动部署命令

这是服务器上的签名命令，不是上线授权。发出 `update-code` 或 `rebuild-visitor` 之前，先完成 [每次重新部署前必问](./ai-deploy-domain-playbook.md#每次重新部署前必问)：模式 A 的访客和后台主机名、后台口令、首页临时入口。然后还要核对整份 `dist/client/`（含 `_astro/`）、Gitee 提交号、重启和 CSS 健康检查。ICP 尚未备案，不要因为装了这个代理就把内地公网切到 `www.xinshenghuozhinan.com` 或 `admin.xinshenghuozhinan.com`。

`xv911.cn` 已放弃。

## 命令只有这四个

配方在 `deploy/update.json`。请求里只能写命令名，不能写脚本、分支或仓库地址。未知步骤会让代理拒绝启动。

| 命令 | 做什么 |
|---|---|
| `update-code` | 从 Gitee `master` 拉到新目录，核对提交号，`npm ci`，`npm test`，用外置数据路径构建，校验整份 `dist/client/` 和 `dist/server/entry.mjs`，切换当前版本，重启访客和后台，做健康检查。CSS 不是 200 就切回上一版。 |
| `rebuild-visitor` | 用当前已发布的那一次提交重新构建访客站。仍然校验整份客户端，只重启访客站。适合收录之后要让页面出现，而代码没有变。 |
| `restart-admin` | 只重启后台，再检查登录页。不拉代码，不构建。 |
| `health` | 只检查，不改任何文件。 |

生产数据在 `/var/lib/xv`（或 `NLG_DATA_ROOT`）。发布目录用 `NLG_RELEASES_DIR`，必须和数据目录分开。这些命令不覆盖内容、点赞、爬虫文件或口令文件，也不运行 `npm run restore`。

`update-code` 和 `rebuild-visitor` 在切换当前版本之前一定先做 `verify-client`。首页没有 `_astro` CSS，或 HTML 引用的文件不在这份 `dist/client/` 里，就不会切换。这是为了避免只换 HTML、样式 404。

## 密钥放在服务器上

新建 `/etc/xv/deploy.env`，权限收紧到部署代理可读。不要提交 Git，不要写进聊天或日志。

```dotenv
DEPLOY_HMAC_SECRET=换成另一串至少16位的随机值
DEPLOY_ALLOW_IPS=127.0.0.1
NLG_RELEASES_DIR=/opt/xv/releases
NLG_DATA_ROOT=/var/lib/xv
NLG_ENTRIES_PATH=/var/lib/xv/content/entries.json
NLG_LIKES_PATH=/var/lib/xv/likes/likes.json
PUBLIC_NLG_ADMIN_DEBUG=0
NLG_VISITOR_UNIT=nlg-visitor
NLG_ADMIN_UNIT=nlg-admin
NLG_VISITOR_HEALTH_URL=http://127.0.0.1:4321/
NLG_ADMIN_HEALTH_URL=http://127.0.0.1:8787/login
DEPLOY_HOST=127.0.0.1
DEPLOY_PORT=8790
```

`DEPLOY_HMAC_SECRET` 不能和 `ADMIN_PASSWORD`、`ADMIN_SESSION_SECRET` 相同，也不能用仓库示例里的占位文字。正式环境必须写 `DEPLOY_ALLOW_IPS`。代理默认只听 `127.0.0.1`。不要把它挂到访客站点的 `server_name` 上。

这次如果首页要临时入口，把上面的 `PUBLIC_NLG_ADMIN_DEBUG` 设为 `1`，并写上 `PUBLIC_NLG_ADMIN_URL=https://<这次确认的后台主机>/crawler`。已确认的偏好是 `https://admin.xinshenghuozhinan.com/crawler`。改完要重新构建，只重启不会变。

启动：

```bash
node --env-file=/etc/xv/deploy.env apps/deploy/server.mjs
```

systemd 示例（仓库不会替你安装）：

```ini
[Service]
WorkingDirectory=/opt/xv/current
EnvironmentFile=/etc/xv/deploy.env
ExecStart=/usr/bin/node apps/deploy/server.mjs
Restart=on-failure
```

访客单元的工作目录用 `/opt/xv/current`，命令是 `node dist/server/entry.mjs`。后台单元同样从 `/opt/xv/current` 启动，并读取 `/etc/xv/admin.env`。当前版本是一个符号链接，指向某一次完整发布目录。

## 怎么调用

在服务器上：

```bash
node --env-file=/etc/xv/deploy.env scripts/deploy-call.mjs health
node --env-file=/etc/xv/deploy.env scripts/deploy-call.mjs restart-admin
node --env-file=/etc/xv/deploy.env scripts/deploy-call.mjs rebuild-visitor
node --env-file=/etc/xv/deploy.env scripts/deploy-call.mjs update-code
node --env-file=/etc/xv/deploy.env scripts/deploy-call.mjs update-code <40位小写提交号>
```

默认连 `http://127.0.0.1:8790`。换地址时设 `DEPLOY_URL`，不要把密钥放进网址。

脚本会签一个 POST `/deploy/jobs`，然后轮询任务。成功时打印任务号、状态和提交号，退出码 0。失败或已回退时退出码 1。它不打印密钥。

手写请求时，正文最多 4KB，不能带查询参数。签名字符串是：

```text
<unix秒>.<随机串>.<METHOD>.<路径>.<正文的sha256十六进制>
```

用 `DEPLOY_HMAC_SECRET` 做 HMAC-SHA256，请求头：

```text
X-NLG-Timestamp: <unix秒>
X-NLG-Nonce: <16到128位字母数字>
X-NLG-Signature: v1=<64位十六进制>
```

时间误差超过 5 分钟，或同一个随机串再用一次，都会拒绝。来源地址不在 `DEPLOY_ALLOW_IPS` 里也会拒绝。

`update-code` 的正文可以是 `{"command":"update-code"}` 或 `{"command":"update-code","git_sha":"<40位>"}`。别的字段一律拒绝。

同一时间只跑一个任务。进行中再发一条会得到 409。

任务结果里的 `status`：`succeeded`、`failed`、`rolled-back`。`rolled-back` 表示新版本已经切过，健康检查没过，当前链接已指回上一版。没有上一版时，失败会停在 `failed`。
