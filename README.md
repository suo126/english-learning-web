# Vibe Coding 多端开发工作区

这是一个专门用于 **Vibe Coding** 的多端项目基地，用来快速构想、搭建和迭代：

- **网站 / Web 应用**（`apps/`）
- **小程序**（`miniapps/`）
- **App 客户端（手机端 / 桌面端）**（`clients/`）
- **共享组件与工具包**（`packages/`）

## 目录结构

```text
vibe-coding/
├── apps/          # 网站、Web 应用、后台系统、API 服务
├── miniapps/      # 微信小程序、Taro / uni-app 跨端小程序
├── clients/       # 手机 App (Expo/RN/Flutter) 与桌面客户端 (Tauri/Electron)
├── packages/      # 跨端共享组件、UI Token、工具库、类型定义
├── docs/          # 需求模板、PRD、设计说明
├── templates/     # 可复用的起手模板
├── AGENTS.md      # 给 AI 编程助手的统一协作规范
└── CLAUDE.md      # Claude 入口指引
```

## 快速开始

在 T3 Code 中打开 **Vibe Coding** 项目，新建对话后直接用自然语言描述你想做的产品即可。

### 示例开场白

- **做网站**：
  > 「在 `apps/my-saas` 帮我做一个 AI 工具落地页，极简深色科技风，带定价模块和交互式 Demo 预览。」
- **做小程序**：
  > 「在 `miniapps/habit-tracker` 用 Taro 搭一个极简打卡小程序，支持每日习惯清单、连续天数统计和日历热力图。」
- **做手机 App**：
  > 「在 `clients/focus-timer` 用 Expo 做一个番茄钟 App，支持专注计时、白噪音切换和统计记录。」
- **做桌面客户端**：
  > 「在 `clients/clip-helper` 用 Tauri + React 做一个轻量级剪贴板历史小工具。」

更多提示词写法可参考 [docs/VIBE_PROMPT_TEMPLATE.md](./docs/VIBE_PROMPT_TEMPLATE.md)。

## 常用工作区命令

```bash
# 安装整个工作区依赖
pnpm install

# 对所有子项目执行构建 / 类型检查 / 代码检查
pnpm build
pnpm typecheck
pnpm lint

# 单独操作某一个子项目（把 <pkg-name> 替换为子项目 package.json 中的 name）
pnpm --filter <pkg-name> dev
pnpm --filter <pkg-name> build
```
