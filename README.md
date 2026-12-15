# 新生活指南 / New Living Guide

永久免费、免注册的静态站：工具仓 · 资料仓 · 需求仓。

## 本地运行

```bash
npm install
npm run dev
```

打开终端提示的本地地址（默认 `http://localhost:4321`）。

```bash
npm run build    # 输出到 dist/
npm run preview  # 预览构建结果
```

## 内容

条目在 `src/content/{tools,materials,demands}/`，字段对齐入库剧本（工具仓 / 资料仓 / 需求仓）。  
需求仓点赞为浏览器 `localStorage` 本地反馈（种子 heat + 本地点赞）。

## 技术

Astro + Tailwind CSS，纯静态输出，无账号、无自建后端。
