# 新生活指南 / New Living Guide

永久免费、免注册的静态站。

仓顺序（已锁）：**工具仓 → 资料仓 → 创意仓 → 经验仓 → 需求仓**  
（Tools · Materials · Ideas · Experience · Demands）

## 怎么打开网站

### 本机（推荐）

```bash
git clone https://github.com/xvyatong/xv.git
cd xv
git checkout cursor/new-living-guide-mvp-c74b
npm install
npm run dev
```

浏览器打开终端里的地址（默认 **http://localhost:4321**）。

生产构建预览：

```bash
npm run build
npm run preview
```

### Cloud Agent 桌面

若你在 Cursor Cloud Agent 会话里：打开本 agent 的 **[Try Live](bc-f17b791b-3570-5c87-b6eb-1e18ceb4c74b#desktop)** 桌面，或在对话里点 Publish / Preview 预览 pill（若已提出发布）。

仓库本身**没有**绑定公开生产域名；不克隆时需靠上述预览 / 桌面，或本地 `npm run dev`。

## 内容

条目在 `src/content/{tools,materials,ideas,experience,demands}/`。  
需求仓点赞：种子 heat + 浏览器 `localStorage`。

## 技术

Astro + Tailwind，纯静态，无账号、无自建后端。
