# 新生活指南 / New Living Guide

永久免费、免注册。母品牌下六个仓，顺序已锁定：

**工具仓 → 资料仓 → 创意仓 → 经验仓 → 娱乐仓 → 需求仓**

访客站只读内容。管理站单独进程，口令登录后改同一份 JSON。点赞记在另一份小文件里，不改内容，也不因此重建整站。

## 怎么在本机打开

```bash
git clone https://github.com/xvyatong/xv.git
cd xv
npm install
```

访客站和点赞在同一个开发进程里。管理站另开，并且要口令。把 `.env.example` 抄成 `.env` 后自己填，或在命令前写上环境变量：

```bash
npm run dev
ADMIN_PASSWORD='你的长口令' ADMIN_SESSION_SECRET='至少十六位的随机串' npm run dev:admin
```

- 访客站：终端里的地址，默认 **http://localhost:4321**
- 点赞：`/api/likes/`，只改赞的计数文件。页面是事先生成的，点赞不会把整站再构建一遍
- 管理站：**http://127.0.0.1:8787**（单独进程，不要挂在访客站下面）

若要把点赞拆出去单独跑：`npm run dev:likes`（默认 `127.0.0.1:8788`）。逻辑和访客站里的接口是同一份。

生产构建：

```bash
npm run build
npm run preview
```

页面在构建时生成。`preview` 用 Node 提供这些静态页，并单独应答点赞。改已发布内容后要重新构建，访客站才会换上新 JSON。管理预览不用等构建。

证书和域名是部署的事，这一版不处理。

## 内容、模板、点赞

| 路径 | 谁可以写 | 作用 |
|------|----------|------|
| `data/entries.json` | 只有管理进程 | 六仓条目。访客站只读已发布的 |
| `data/donate.json` | 随代码改 | 五个现成平台的外链：`afdian`、`sponsors`（Gitee 或 GitHub Sponsors）、`kofi`、`wechat_qr`（赞赏码图片地址）、`alipay`。空着就显示「填你的链接」。图片只外链，不放进仓库 |
| `templates/vaults/` | 随代码改 | 六仓列表卡、详情、空状态。访客站和管理预览调用同一套 |
| `data/likes.json` | 只有点赞进程 | 全球赞数。不进内容 JSON。默认不提交 |

草稿和已归档不会出现在访客站。「随便逛逛」只在已发布条目里随机开一条；一条都没有就说明还是空的。

需求仓只收 `agent` 或 `crawler` 写入的条目。访客只能点赞。配图和安装包都是外链，本站不存文件。

登录这一版是口令 + HttpOnly 会话，密钥放在环境变量里。后面换成 Passkey。

## 备份

快照内容 JSON、分仓模板，以及已经存在的赞数文件：

```bash
npm run backup
npm run restore -- backups/<那次快照的目录名>
```

恢复前会核对 `entries.json` 的校验。备份目录默认在 `backups/`，不进公开页面，也不提交。

## 检查

```bash
npm test
```
