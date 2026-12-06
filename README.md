# CET-4 Studio（英语四级沉浸式刷题与精读工作台）

个人本地优先（Local-First）的大学英语四级（CET-4）全真刷题、听力精听、阅读教练精析与复习工作台。

## 核心特性
- **五种按篇独立学习模式**：精学模式（防误触点词查词 + 单句/单选项 `译` + 不泄答案定位提示 + 单题核对）、考试模式（严格盲考 + 纸面荧光笔划重点）、解析模式（上帝视角只读题干/选项 + 四 Tab 深度精析）、阅读模式、错题模式（错题重考自动消错）。
- **阅读 v2 教练精析**：砍废话·串词珠（含生词脱敏 + 红绿黄信号灯）、空壳主语指代回溯、长难句显主干、移动端吸顶钉住、选错心理归因置顶与 6 大高频错因标签打通 `/review` 学习诊断。
- **听力精听与四 Tab 深度精析**：倍速/波形进度跨 Tab 记忆、三级精准回听（答案句 / 答案范围 / 题干）、句级时间戳联动与 5 模块逐题解析。
- **写作与翻译 15 分制批改**：本地离线规则诊断 + OpenAI 兼容 LLM 精批缓存。
- **SM-2 遗忘曲线生词本与错题本**：点词即查即存、闪卡/听写复习、一键导出 Markdown。
- **多端/多用户隔离与游客升账号**：支持开箱即用游客会话，注册或登录邮箱账号（scrypt + HMAC 会话 Cookie）后自动原子合并当前游客的作答、错题与生词本。

## 技术栈
- **框架与语言**：Next.js 15 (App Router) + React 19 + TypeScript + Tailwind CSS 4
- **数据层**：Drizzle ORM + `@libsql/client` + 本地 SQLite (`data/studio.db`，零外部数据库依赖)
- **数据校验**：Zod

## 目录结构
```text
.
├── content/papers/       # 静态真题包（paper.json + 示例音频）
├── data/                 # 本地运行期数据（studio.db、server.log，已 gitignore）
├── raw/                  # 真题批量导入暂存目录
├── scripts/              # 真题校验、音频对齐、AI 预热及 Windows 独立后台启停脚本
├── src/
│   ├── app/              # Next.js App Router 页面与 API Route Handlers
│   ├── components/       # 刷题工作台、听力播放器、阅读扒骨/教练卡片、复习与统计面板
│   └── lib/              # Paper Schema、SQLite/Drizzle、AI 客户端、词典、计分、SM-2 与方法库
├── .env.example          # LLM 接口配置模板
├── 启动四级工作室.bat     # Windows 一键独立后台启动并打开浏览器
└── 停止四级工作室.bat     # Windows 一键停止后台服务
```

## 本地启动

1. 安装依赖（推荐使用 `pnpm`）：
   ```bash
   pnpm install
   ```
2. （可选）配置 OpenAI 兼容 LLM 用于启用 AI 精析与作文/翻译批改：
   ```bash
   cp .env.example .env.local
   # 编辑 .env.local 填入 LLM_BASE_URL / LLM_API_KEY / LLM_MODEL
   ```
   > 未配置 `LLM_API_KEY` 也可直接打开内置示例卷 `sample-cet4` 体验完整听力与阅读 v2 教练精析演示。
3. 启动本地开发服务：
   ```bash
   pnpm dev
   ```
   浏览器访问 `http://localhost:3000`。

## 常用脚本

| 命令 | 说明 |
| :--- | :--- |
| `pnpm dev` | 启动本地开发服务（默认监听 `0.0.0.0:3000`） |
| `pnpm build` | 执行 Next.js 生产构建 |
| `pnpm start` | 启动生产服务（前台） |
| `pnpm start:bg` | Windows 脱离终端独立后台启动生产服务（配合 `stop:bg` / `restart:bg` / `status:bg`） |
| `pnpm typecheck` | 运行 TypeScript 类型检查 |
| `pnpm exec tsx scripts/check-auth-merge.ts` | 使用临时数据库运行游客合并与密码校验回归脚本 |
| `pnpm validate:papers` | 使用 Zod 校验 `content/papers/` 下所有 `paper.json` 与音轨引用 |
| `pnpm prewarm:listening` | 批量预热听力整篇深度精析并写入本地 `ai_cache` |
| `pnpm batch:convert` | 扫描 `raw/` 下未转换目录，调用轻量模型转 Core `paper.json` 并校验归档 |
