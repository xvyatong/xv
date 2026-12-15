# 新生活指南 / New Living Guide

永久免费、免注册的静态站。

仓顺序（已锁）：**工具仓 → 资料仓 → 创意仓 → 经验仓 → 娱乐仓 → 需求仓**  
（Tools · Materials · Ideas · Experience · Entertainment · Demands）

## 怎么打开网站

### 本机（推荐）

```bash
git clone https://github.com/xvyatong/xv.git
cd xv
npm install
npm run dev
```

浏览器打开终端里的地址（默认 **http://localhost:4321**）。

生产构建预览：

```bash
npm run build
npm run preview
```

## 内容

条目在 `src/content/{tools,materials,ideas,experience,entertainment,demands}/`。  
需求仓点赞：种子 heat + 浏览器 `localStorage`。  
配图用外链，不把非代码资源存进本站。

## 技术

Astro + Tailwind，纯静态，无账号、无自建后端。
