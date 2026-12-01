# Vibe Coding 工作区规则 (AGENTS.md)

本仓库是用于 **Vibe Coding** 的多端孵化工作区，专门用来快速构思、搭建并迭代 **网站（Web）、小程序（Mini-program）、App 客户端（Mobile / Desktop）**。

## 1. 目录规划与归属

每次接到新需求时，按目标形态把新项目建在对应目录下（使用 kebab-case 命名，例如 `apps/landing-page`）：

| 目录 | 用途 | 常见默认技术栈（用户未指定时优先选用） |
| :--- | :--- | :--- |
| `apps/` | 网站、Web 应用、H5、管理后台、API 服务 | React + Vite + TypeScript + Tailwind CSS，或 Next.js / Astro |
| `miniapps/` | 微信小程序、支付宝/抖音小程序、跨端小程序 | Taro (React/TS) 或 uni-app (Vue3)，或微信原生小程序 |
| `clients/` | 手机 App、桌面端客户端 | 手机端优先 Expo (React Native + TS)；桌面端优先 Tauri 或 Electron |
| `packages/` | 多个项目复用的 UI 组件、工具库、API 类型与 SDK | TypeScript + tsup / unbuild |
| `docs/` | 需求描述、PRD、交互草图、接口约定与复盘记录 | Markdown / Mermaid |
| `templates/` | 个人沉淀的起手模板与设计规范 | 按需存放 |

## 2. Vibe Coding 标准工作流

1. **快速对齐 MVP（不盲目堆砌）**
   - 优先确认：目标用户、核心 1~3 个功能、视觉风格偏好（如极简、Bento、科技暗色、清新日系等）。
   - 若用户要求明确，直接动手搭建最小可运行原型，先做出能跑能看的版本再迭代。
2. **脚手架与依赖管理**
   - JavaScript / TypeScript 项目统一优先使用 `pnpm` 安装依赖，遵循根目录 `pnpm-workspace.yaml`。
   - 每个子项目必须自带独立的 `package.json`（原生小程序或 Flutter/Rust 等非 Node 项目除外）和清晰的 `README.md` 启动说明。
3. **视觉与交互底线**
   - 网站/H5 默认做好桌面端与移动端响应式适配，避免使用简陋默认样式或占位假数据敷衍核心交互。
   - 小程序与移动端注意安全区、导航栏适配、加载态与空状态。
4. **交付前自检**
   - 每次改动后，至少在对应子项目内跑通构建或类型检查（如 `pnpm --filter <name> build` / `typecheck`），若涉及 Web 页面可启动开发服务器确认无明显运行报错。
   - 汇报结果时给出：项目路径、启动命令、关键文件说明，以及下一步可继续 Vibe 的方向。

## 3. 边界与安全

- 只修改当前需求对应的子项目和共享包，不要改动无关的子项目。
- 密钥、Token、AppSecret 统一通过 `.env` / 环境变量读取，严禁硬编码或提交到 Git（`.env` 已被 `.gitignore` 忽略，必要时提供 `.env.example`）。
- 若使用 T3 Code 的 worktree 模式开发，一个功能/一个子项目建议单开线程或在当前分支干净提交。
