# CET-4 Studio (`apps/cet4-studio`)

个人本地优先（Local-First）的大学英语四级刷题与精读工作台。

## 核心架构
- **技术栈**：Next.js (App Router) + TypeScript + Tailwind CSS + Drizzle ORM + 本地 SQLite (`data/studio.db`)
- **动静分离**：
  - 静态真题包：`content/papers/<paperId>/`（`paper.json` + `audio.wav` / `audio.mp3`）
  - 动态个人资产：本地 SQLite（作答记录、错题与笔记、生词本、查词离线缓存、AI 解析缓存）
- **详细架构与 Schema 契约**：见 [../../docs/architecture.md](../../docs/architecture.md)

## 快速启动

1. （可选）配置 OpenAI 兼容 LLM 用于复盘态「AI 精讲」：
   ```bash
   cp .env.example .env.local
   # 编辑 .env.local 填入 LLM_BASE_URL / LLM_API_KEY / LLM_MODEL
   ```
2. 校验静态真题包格式与引用完整性：
   ```bash
   pnpm --filter @vibe/cet4-studio validate:papers
   ```
3. 启动本地开发服务器：
   ```bash
   pnpm --filter @vibe/cet4-studio dev
   ```
   浏览器访问 `http://localhost:3000`。

## 常用脚本

| 命令 | 说明 |
| :--- | :--- |
| `pnpm --filter @vibe/cet4-studio dev` | 启动本地开发服务（默认监听 `0.0.0.0:3000`） |
| `pnpm --filter @vibe/cet4-studio build` | 执行 Next.js 生产构建 |
| `pnpm --filter @vibe/cet4-studio start:bg` | Windows 脱离终端独立后台启动生产服务（配合 `stop:bg` / `restart:bg` / `status:bg`） |
| `pnpm --filter @vibe/cet4-studio typecheck` | 运行 TypeScript 类型检查 |
| `pnpm --filter @vibe/cet4-studio validate:papers` | 使用 Zod 校验 `content/papers/` 下所有 `paper.json` 与音轨 |
| `pnpm --filter @vibe/cet4-studio prewarm:listening` | 批量预热听力整篇深度精析并写入本地 `ai_cache` |
| `pnpm --filter @vibe/cet4-studio batch:convert` | 扫描 `raw/` 下未转换目录，调用轻量模型转 Core `paper.json` 并校验归档 |
