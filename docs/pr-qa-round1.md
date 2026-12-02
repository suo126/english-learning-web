# PR: Round 1 QA 全面修复与核心刷题体验升级（CET-4 Studio）

> **分支**：`t3/reverse-english-learning-site`（基于 baseline 提交的独立 PR 提交）  
> **范围**：`apps/cet4-studio/`、`docs/pr-qa-round1.md`

---

## 一、背景与关联 Issue 来源

本 PR 综合消化了多 Agent 真实模拟考生走查产出的 4 份 Issue 报告（桌面端 + 移动端 iPhone 14 Pro Max + 产品/代码深度审计 + API 与 37 套真题语料库全量质量审计）：

1. `docs/qa-issues-round1.md` — 桌面端 + 移动端全流程模拟考生走查（9 个 Issue）
2. `docs/qa-issues-mobile.md` — 移动端（iPhone 14 Pro Max）专项体验走查（7 个 Issue）
3. `docs/qa-issues-arch.md` — 代码架构与学生心智深度审计（8 个 Issue）
4. `docs/qa-issues-api.md` — 后端接口边界与 37 套真实语料库自动化质检（2 个 Issue）

---

## 二、已解决的核心 Issue 清单

### P0 阻断级缺陷（全部修复）
- **点词弹窗点击自身即关闭 + 移动端越界裁切**（`WordPopover.tsx`）
  - 根因：弹窗根节点未阻止点击事件冒泡，导致点击“发音 / 释义输入框 / 一键加入生词本”均冒泡至外层 `PracticeWorkspace` 立即关闭弹窗；移动端按固定桌面坐标渲染被底部答题栏遮挡。
  - 修复：为弹窗根节点补齐 `onClick={(e) => e.stopPropagation()}`；桌面端增加滚动自动关闭（忽略弹窗内部滚动）；移动端改为自适应底部卡片停靠在答题栏上方（`max-sm:!bottom-20 max-sm:!left-3 max-sm:!right-3`）。
- **交卷零确认 + 未作答题目批量污染错题本 + 无法单篇判分**（`api/attempts/route.ts`、`PracticeWorkspace.tsx`、`api/review/wrong/route.ts`）
  - 根因：提交硬编码 `scope: "full"` 且无未答提醒，服务端将所有 `userAnswer === "未答"` 的空白题全部写入 `wrong_questions`，造成单篇练习后错题本瞬间膨胀 50+ 条垃圾记录。
  - 修复：
    - 服务端跳过 `userAnswer === "未答"` 的错题同步，只记录真实做错的题；
    - 前端新增**「提交本篇」**（`scope: activeUnitId`）与**「整卷交卷」**（`scope: "full"`）双模式提交，未答完时弹出清晰确认提示；
    - 复盘页与接口新增 `DELETE /api/review/wrong?cleanup=unanswered` 一键清理历史「未答」占位记录。

### P1 核心交互与内容缺陷（全部修复）
- **听力 8 单元共用整卷 25 分钟 MP3 时，切篇强制暂停并重置回 `0:00`**（`ListeningPlayer.tsx`）
  - 修复：识别连续整卷音轨（`isSharedContinuousTrack`）并通过 `key={audioSrc}` 复用同一 `<audio>` 实例，切换听力单元时保持播放进度不断播并显示“整卷连续音轨 · 切篇不断播”徽标；移除假 `1:00` 占位时长，改为 `--:--` 直至元数据就绪；新增 `audio.load()` 兜底与清晰报错反馈；保持 `preload="metadata"` 避免无谓带宽浪费。
- **底部 55 题答题卡横向溢出、移动端仅见 6 题**（`PracticeWorkspace.tsx`）
  - 修复：重构为紧凑吸底栏（左侧「答题卡 已答/总题」展开按钮 + `sm+` 仅展示当前篇目 5–10 题号），点击展开**按题型分组的答题卡总览抽屉**（听力理解 / 选词填空 / 长篇阅读匹配 / 仔细阅读），附颜色图例、一键跳题、点击空白或 `Esc` 收起。
- **选词填空（Banked Cloze）来回翻滚、无法边读边选**（`TokenReader.tsx`）
  - 修复：右侧备选词库（A–O）支持桌面端 `lg:sticky lg:top-0` 吸顶，且点击词条直接填入当前聚焦空并自动跳往下一空；点击原文任意行内空格（`{{26}}`–`{{35}}`）弹出**行内快速选词抽屉**，支持已用词灰显+标注占用题号、清除已选与上一空/下一空快捷切换。
- **长篇阅读 10×12 字母矩阵在移动端过长且无占用提示**（`TokenReader.tsx`）
  - 修复：改为紧凑 6 列自适应网格，为已被其他题选用的段落字母添加右上角小圆点与悬停提示（不禁止合理的重复匹配）。
- **首页 38 套卷无筛选/搜索、演示卷置顶、移动端首页超长**（`loader.ts`、`PaperLibraryClient.tsx`、`app/page.tsx`、`TopNav.tsx`）
  - 修复：真实 2020–2025 真题按考期倒序置前（`cet4-2025-12-1` 第一），`sample-cet4` 移至末尾；首页新增**“继续上次刷题”快捷条**、**年份筛选（2025–2020）**、**类型/进度筛选（完整套卷 / 阅读专练 / 已刷过）**、**关键词搜索**与默认展示 12 套+一键展开；`TopNav` 的「刷题台」自动记忆最近练习试卷。
- **复盘页 100+ 错题单页平铺无筛选分页**（`ReviewClient.tsx`）
  - 修复：新增**按试卷筛选下拉框**、**错题与生词关键词搜索**、**每页 20 条渐进加载**、移动端操作按钮自动换行，以及**一键清理历史「未答」项**。
- **20 套真实真题中 55 处英文缩写误分句**（`scripts/batch-ingest-2020-2025.py` + 20 份 `paper.json`）
  - 修复：升级分句正则排除 `Mr.` / `Mrs.` / `Ms.` / `Dr.` / `Prof.` / `U.S.` / `U.K.` / `e.g.` / `i.e.` / `etc.` 等常见缩写，并对 20 套存量真题完成回填合并（共修复 55 处断句）。

### P2 状态一致性与学生视角打磨（全部修复）
- **草稿水合竞态与计时器/URL 同步**（`PracticeWorkspace.tsx`）
  - 加入 `hydratedRef` 守卫防止挂载首帧用空对象覆盖草稿；计时器 `elapsedSec` 纳入本地草稿持久化；切换模块/篇目时用 `history.replaceState` 轻同步 URL `?part=&unit=`，刷新页面仍停留在当前篇目；监听 `searchParams` 变化修复同卷深链跳转；「重做」同步清空写作与翻译草稿；考试模式未交卷切换复盘态增加确认保护。
- **AI 精讲已缓存内容自动展示**（`api/ai/explain/route.ts`、`AiExplainBox.tsx`）
  - 新增 `GET /api/ai/explain?paperId=...&questionId=...`，组件挂载自动读取已有缓存，避免零成本复用还要重新点击。
- **写作/翻译页考试模式查词管控与去技术黑话**（`WritingView.tsx`、`TranslationView.tsx`、`app/page.tsx`、`ReviewClient.tsx`）
  - 传入 `isExamMode` 统一管控考试模式查词；清理页面中 `动静分离 / Core 层 / 二期规划 / ai_cache / 本地 SQLite` 等开发术语，替换为面向四级考生的清晰文案。
- **移动端窄屏专项打磨**（`TopNav.tsx`、`ListeningPlayer.tsx`、`ReviewClient.tsx`）
  - 顶栏导航在 `< sm` 窄屏自动切换紧凑单行短文案（`卷库 / 刷题 / 错题本` + `whitespace-nowrap`），彻底消除 430px 视口下的两行折断；
  - 听力播控栏支持 `sticky top-14` 吸顶，且进度条在移动端独占一整行（全宽易拖），下滑看题/看原文时随时可暂停与 ±5 秒微调；
  - 生词本「手动添加」表单默认折叠为快捷按钮，释放移动端首屏高度，并增大卡片朗读与删除图标热区。

---

## 三、验证与回归结果

1. **全量真题 Schema 校验**：`pnpm --filter @vibe/cet4-studio validate:papers` — **38 / 38 套全部 `[PASS]`**（含修复 55 处缩写断句后的 20 套真题）。
2. **TypeScript 类型检查**：`pnpm --filter @vibe/cet4-studio typecheck` — **0 错误**。
3. **生产构建**：`pnpm --filter @vibe/cet4-studio build` — **Compiled successfully（0 lint/type 告警）**。
4. **线上接口与 SSR 回归**（`http://localhost:3000`）：
   - SSR 200：`/`、`/practice/cet4-2025-12-1`、`/practice/cet4-2024-12-1`、`/review`
   - `GET /api/papers`：返回 38 套，首卷 `cet4-2025-12-1`，末卷 `sample-cet4`
   - `POST /api/attempts`（`scope: "r-sec-c-1"` 仅答 2/5 题）：返回 `objectiveTotal: 5`，且 `GET /api/review/wrong` 中 **`未答` 记录为 0 条**
   - `GET /api/ai/explain`：正常返回缓存态（`200`）
   - `GET /api/papers/cet4-2025-12-1/audio`（`Range: bytes=0-1023`）：返回 `206 Partial Content`
   - `DELETE /api/review/wrong?cleanup=unanswered`：返回 `200`
