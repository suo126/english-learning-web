# CET-4 Studio QA 首轮全站巡检报告（Round 1）

## 一、巡检摘要表

### 1. 测试环境与范围

| 项目 | 详情 |
| --- | --- |
| **本地构建版** | 分支 `main` · Commit `1dc713d`（含 PR #27 点词修复与 PR #28 静态精析）· `http://localhost:3000`（Next.js 15.5.29，独立临时 SQLite `CET4_DB_PATH`） |
| **线上 Workers 版** | `https://cet4.suobai.dpdns.org`（Cloudflare Workers + OpenNext + R2 + Turso，注：尚未部署 PR #27） |
| **音频 CDN** | `https://audio.suobai.dpdns.org` |
| **浏览器与工具** | Chromium `154.0.8037.57` + Playwright Core（桌面 `1440×900` / 移动端 `390×844`） |
| **巡检时间** | `2026-12-07T13:11Z – 13:30Z` |

### 2. 必测路径总览（PASS / FAIL / BLOCKED）

| 优先级 | 巡检路径 | 本地状态 | 线上状态 | 说明与关联 Bug |
| --- | --- | --- | --- | --- |
| **P0** | 1. 首页卷库 `/`（38 套卡片、筛选、搜索、返回恢复） | **FAIL** | **FAIL** | 卡片 38 套、筛选（年/完整卷/仅阅读/搜索）及返回状态/滚动/高亮恢复均正常；但未设 `AUTH_SECRET` 时本地 `pnpm build && pnpm start` 全站 API 500（[BUG-003]）；本地未注 `AUDIO_BASE_URL` 构建导致「有音频」仅 1 套（[BUG-006]）；全站缺 `/favicon.ico` 404（[BUG-011]） |
| **P0** | 2. 阅读 3 种题型 × 模式切换（`sample-cet4` / `cet4-2025-12-1`） | **FAIL** | **FAIL** | 选词填空（点空+词库）、长篇匹配、仔细阅读（A–D/排除/答题卡只看标记）、精学核对解析（`/api/answer-check` 200 + 高亮定位句）、解析模式切题、考试模式防泄题均正常；但仔细阅读选完选项直接按 `F` 标旗失效（[BUG-005]），选词填空顶部词库二次点击无法取消选中（[BUG-008]） |
| **P0** | 3. 点词查词 + 存生词本（`cet4-2025-12-1` + `/api/dict`） | **FAIL** | **BLOCKED** | 本地普通词/弯引号（`student’s`、`don’t`）/变形词（`studies`、`stopped`）均 200 返回有效中文释义（327–1654 ms），且「一键加入生词本」可在 `/review?tab=vocab` 持久化；但生僻专名/生造词（`ChatGPT`、`Xylophoniaz`）被 MyMemory 兜底成无关乱码并缓存（[BUG-007]）。线上 Workers 尚未部署 PR #27（已知 BLOCKED） |
| **P0** | 4. 作答草稿恢复与提交（本地完整测） | **FAIL** | — | 有既有 `cet4_guest` Cookie 时草稿刷新可恢复、`提交本篇`/`整卷交卷` 200 且错题进 `/review`；但首次直达刷题页时多个 `/api/*` 并发下发不同 `cet4_guest` Cookie 造成草稿偶发刷新归零（[BUG-001]）；空交卷弹窗确认后后端返回 400（[BUG-002]） |
| **P1** | 5. 听力播放与考场模式（`cet4-2025-12-1` + `cet4-2025-12-3`） | **PASS** | **PASS** | `audio.suobai.dpdns.org` M4A 加载正常（`readyState=4`, `1371.18s`），播放/暂停/倍速 `1.25x`/回听定位句、考场锁控 `1.0x` 与隐藏题干均正常；`cet4-2025-12-3` 无听力提示与「确认进入只测阅读模式」弹窗取消/确认均正常（仅受全局 `/favicon.ico` 404 影响，已在 [BUG-011] 单独记录） |
| **P1** | 6. 账号注册/登录/游客合并/退出隔离（本地临时 DB） | **FAIL** | — | 注册后原游客错题（4 道）与生词（1 个）成功合并到账号且重登可找回；但在 `/review` 或 `/practice/[paperId]` 直接点击「退出」后当前页未清旧账号数据（[BUG-004]），且游客未交卷的本地草稿与 `cet4-last-position` 未做账号切换隔离/迁移（[BUG-009]） |
| **P1** | 7. 复盘页 `/review` 与 Markdown 导出（本地） | **PASS** | — | 学习诊断统计面板、错题状态切换/错因标注与筛选/笔记保存、生词掌握切换/遮盖自测/SM-2 闪卡、`/api/export/markdown`（200, `text/markdown`, 含错题与生词）均正常 |
| **P2** | 8. 移动端视口 `390×844`（`/`、`/practice`、`/review`、`/login`） | **FAIL** | **FAIL** | `WordPopover` 底部停靠与底部答题卡/提交栏均无遮挡裁切；但全站顶部导航 `TopNav` 在 `390px` 视口横向溢出（游客态 `416px`、已登录态 `518px`），「登录」及用户名/「退出」按钮被裁切且全站出现横向滚动条（[BUG-010]） |

### 3. 阅读中文译文现状记录（38 套全量扫描）

- **现状**：全部 38 套已发布试卷中，**仅 `sample-cet4`（1/38）** 包含阅读原文逐句中文译文（`sentence.zh`）、题干译文（`promptZh`）及选项译文（`option.zh`），可正常点击「双语对照」与题干/选项「译」按钮。
- **其余 37 套历年真题（`cet4-2020-07-1` 至 `cet4-2025-12-3`，含 `cet4-2025-12-1`）**：阅读原文均无「双语对照」按钮（`sentence.zh` 缺失）；题干与选项的「译」按钮展开后提示 `本题暂无内置题干译文，可先自行翻译后核对原文。` 与 `本选项暂无内置译文，可先在原文中定位其出处。`（属内容数据覆盖现状，按要求记录备查）。

### 4. Bug 数量统计

| 级别 | 新发现 Bug 数 | BLOCKED / 已知 |
| --- | --- | --- |
| **P0** | 3（BUG-001 ~ BUG-003） | 0 |
| **P1** | 6（BUG-004 ~ BUG-009） | 1（线上 Workers 未部署 PR #27） |
| **P2** | 2（BUG-010 ~ BUG-011） | 0 |
| **合计** | **11** | **1** |

---

## 二、结构化 Bug 清单

### [BUG-001] [P0] 首次直达刷题页时多个 `/api/*` 并发下发不同 `cet4_guest` Cookie，导致草稿写入错位、刷新后作答记录丢失
- **环境**：local（代码层面线上同理） | Viewport: 1440×900 | Mode: study
- **复现 URL**：`http://localhost:3000/practice/cet4-2025-12-1?part=reading`
- **前置状态**：全新无 Cookie 浏览器会话（未先访问 `/`），直接打开刷题页 URL
- **复现步骤**：
  1. 清空 Cookie 与 `localStorage`，直接访问 `/practice/cet4-2025-12-1?part=reading`。
  2. 在 `r-sec-a`、`r-sec-b`、`r-sec-c-1` 勾选若干题并标旗，随后刷新页面（`page.reload()`）。
- **预期**：单次会话仅生成 1 个稳定的 `cet4_guest` 身份 ID，刷新后草稿从 `localStorage` 完整恢复。
- **实际**：页面挂载时并发发出 `/api/auth/me`、`/api/papers/cet4-2025-12-1`、`/api/me/paper?paperId=cet4-2025-12-1`，三个接口各自 mint 了 3 个不同的 `cet4_guest` UUID 并在响应头 `Set-Cookie` 竞态覆盖。当 `/api/me/paper` 早于另外两个请求返回时，前端 `storageKey` 使用了旧 UUID（如 `467ac574-...`）写入草稿，而浏览器最终保存的 `cet4_guest` Cookie 被后续响应覆写为另一个 UUID；刷新页面后 `答题卡` 从 `7/55 · 标记 1` 归零为 `0/55 · 标记 0`。
- **证据**：
  - 实测抓包 `Set-Cookie`：同一首次请求中分别返回 `cet4_guest=9f0296bc-701d-4779-b3ff-e82d849fc163...`（`/api/auth/me`）、`cet4_guest=46415f90-446e-4898-bfd9-28236d76e7b2...`（`/api/papers/cet4-2025-12-1`）、`cet4_guest=60f624b2-7f64-4025-bc28-af5452213530...`（`/api/me/paper`）。
  - 实测回归结果（P0-4 首轮运行）：刷新前 `sheetCounter: "答题卡 7/55"`, `flagCounter: "标记 1"`, `draftKeys: ["cet4-draft:467ac574-f868-4417-971f-270398e83599:cet4-2025-12-1:35efb9c5c26802d0"]`；`page.reload()` 后变为 `sheetCounter: "答题卡 0/55"`, `flagCounter: "标记 0"`。
- **疑似根因定位**：
  - `src/app/api/auth/me/route.ts`（L7-24）、`src/app/api/papers/[paperId]/route.ts`（L19-38）、`src/app/api/me/paper/route.ts`（L22-50）均无条件调用 `resolveIdentity(req)` 并通过 `applySessionCookies` 下发新 `cet4_guest`（且 `/api/me/paper` 返回了 `Cache-Control: private, max-age=60`）。
  - `src/components/practice/PracticePaperClient.tsx`（L73-85）通过 `Promise.all` 并发请求上述接口，与 `src/components/layout/TopNav.tsx`（L51）并发请求 `/api/auth/me` 发生竞态。
- **验收断言（给修复 Agent 跑）**：全新无 Cookie Context 下直接打开 `/practice/cet4-2025-12-1?part=reading`，监听所有 `/api/*` 响应的 `Set-Cookie` 中最多只有 1 个请求下发新 `cet4_guest`（或仅由 `/api/auth/me`/`/api/me/paper` 单一入口签发且串行/去重），勾选 3 题后 `page.reload()`，`button:has-text("答题卡")` 必须稳定显示 `3/55`。

---

### [BUG-002] [P0] 空交卷确认弹窗与 `/api/attempts` 后端校验矛盾：用户点击「确定」后必定返回 400 并弹出失败警告
- **环境**：local（代码层面线上同理） | Viewport: 1440×900 | Mode: study
- **复现 URL**：`http://localhost:3000/practice/cet4-2025-12-1?part=reading&unit=r-sec-c-1`
- **前置状态**：当前篇（`r-sec-c-1`）或整卷未作答任何题目（`0` 题已选）
- **复现步骤**：
  1. 进入 `/practice/cet4-2025-12-1?part=reading&unit=r-sec-c-1`，保持 `0` 题已选。
  2. 点击底部「提交本篇」按钮，在弹出的确认框 `本篇（Section C · 仔细阅读 · Passage One）尚未勾选任何选项，确认直接提交查看答案与解析吗？` 中点击「确定」。
- **预期**：要么前端禁止空交卷（禁用按钮或提示需至少作答 1 题，如「错题重考」的校验），要么允许用户按弹窗承诺「直接提交查看答案与解析」并成功解锁本篇解析视图。
- **实际**：前端放行后向 `POST /api/attempts` 发请求，后端返回 `HTTP 400`，页面弹出阻塞报错 `alert("提交判分失败，请检查本地服务状态。")`。
- **证据**：
  - Dialog 1 (`confirm`): `"本篇（Section C · 仔细阅读 · Passage One）尚未勾选任何选项，确认直接提交查看答案与解析吗？"`
  - Network: `POST http://localhost:3000/api/attempts` → `400 Bad Request`，响应体 `{"error":"No valid answers submitted for selected scope"}`
  - Dialog 2 (`alert`): `"提交判分失败，请检查本地服务状态。"`
  - Console Error: `Failed to load resource: the server responded with a status of 400 (Bad Request)`
- **疑似根因定位**：
  - `src/components/practice/PracticeWorkspace.tsx`（L1403-1410 单篇空提交提示、L1450-1457 整卷空提交提示）文案鼓励用户确认空交卷以查看解析；
  - `src/app/api/attempts/route.ts`（L123-131）强制校验 `Object.keys(scopedObjectiveAnswers).length === 0 && !hasSubjectiveText` 并返回 `400`。
- **验收断言（给修复 Agent 跑）**：在 `/practice/cet4-2025-12-1?part=reading&unit=r-sec-c-1` 未选任何选项点击「提交本篇」，确认弹窗后不得出现 HTTP 400 或 `提交判分失败` alert（要么提示需先作答后拦截请求，要么 200 解锁本篇答案与解析）。

---

### [BUG-003] [P0] 未手动配置 `AUTH_SECRET` 时按文档执行 `pnpm build && pnpm start`（及本地启动脚本）全部 `/api/*` 返回 500
- **环境**：local | Viewport: 1440×900 | Mode: study
- **复现 URL**：`http://localhost:3000/` 及 `http://localhost:3000/practice/cet4-2023-12-1`
- **前置状态**：仓库根目录无 `.env`（仅提供 `.env.example`），按 `CET4_DB_PATH=... pnpm build && pnpm start` 启动本地生产版
- **复现步骤**：
  1. 在未额外设置 `AUTH_SECRET` 环境变量的终端执行 `CET4_DB_PATH=/tmp/cet4-qa-db/studio.db pnpm build && pnpm start`。
  2. 使用浏览器访问 `http://localhost:3000/` 并点击任意试卷卡片进入 `/practice/cet4-2023-12-1`。
- **预期**：本地一键构建启动（包括 `scripts/start-local.ps1` / `启动四级工作室.bat`）应自动生成或回退本地开发密钥，首页统计、卷库进度与试卷详情页正常加载。
- **实际**：`next start` 默认处于 `NODE_ENV=production`，所有调用 `resolveIdentity` 的接口（`/api/auth/me`、`/api/me/overview`、`/api/papers`、`/api/papers/[paperId]`、`/api/me/paper`）全部返回 `HTTP 500`，试卷详情页卡在「试卷加载失败，请检查网络后重试。」无法使用。
- **证据**：
  - Network：`GET /api/auth/me`、`GET /api/me/overview`、`GET /api/papers`、`GET /api/papers/cet4-2023-12-1`、`GET /api/me/paper?paperId=cet4-2023-12-1` 均返回 `500 Internal Server Error`。
  - 服务端日志：`Error: AUTH_SECRET must be set in production at ... (/api/auth/me/route.js, /api/papers/route.js)`。
- **疑似根因定位**：
  - `src/lib/auth/secret.ts`（L6-12）仅在 `NODE_ENV !== "production"` 时回退 `DEV_AUTH_SECRET`，在 `NODE_ENV === "production"` 且未设 `AUTH_SECRET` 时直接 `throw`；
  - `package.json`（L17 `start`）、`scripts/start-local.ps1`（L87-109）、`启动四级工作室.bat` 均未在本地启动时自动读取/生成 `.env` 或注入本地持久化随机 secret（同时 `next.config.ts` L5 启用了 `output: "standalone"`，导致 `pnpm start` 触发 `next start does not work with output: standalone` 警告）。
- **验收断言（给修复 Agent 跑）**：在无 `.env` 且未传 `AUTH_SECRET` 环境变量下执行本地启动脚本或 `pnpm start`，访问 `http://localhost:3000/practice/cet4-2025-12-1`，`/api/auth/me` 与 `/api/papers/cet4-2025-12-1` 应返回 `200`（若需在非本地环境强制 `AUTH_SECRET`，可依据 Cloudflare/显式生产标识或本地启动脚本自动落盘随机密钥）。

---

### [BUG-004] [P1] 在 `/review` 或 `/practice/[paperId]` 页面点击顶部「退出」后当前页仍展示旧账号数据，需手动刷新才切回空白游客态
- **环境**：local（代码层面线上同理） | Viewport: 1440×900 | Mode: study / review
- **复现 URL**：`http://localhost:3000/review` 与 `http://localhost:3000/practice/cet4-2025-12-1?part=reading`
- **前置状态**：已登录测试账号，且存在错题 4 道、生词 1 个（或已在刷题页勾选 `1/55` 题）
- **复现步骤**：
  1. 在 `/review` 页面确认显示 `错题复盘 (4)` 与 `生词本 (1)`。
  2. 点击顶部导航栏右上角「退出」按钮，等待请求完成（不手动刷新）。
  3. 观察页面内容；另在 `/practice/cet4-2025-12-1` 勾选 1 题后点击「退出」对比。
- **预期**：退出登录后立即切换为新空白游客身份，`/review` 列表与统计清零为 `(0)`，刷题页重置为新游客空白状态。
- **实际**：`TopNav` 立即变为「登录 / 注册」，但 `/review` 页面仍然保留显示 `错题复盘 (4)` 与 `生词本 (1)`；`/practice/cet4-2025-12-1` 仍然保留显示 `答题卡 1/55`。只有手动执行整页刷新（`goto('/review')`）后才显示 `错题复盘 (0)`、`生词本 (0)` 与 `答题卡 0/55`。
- **证据**：
  - `/review` 点击退出 800ms 后实测：`hasLogoutBtn: false`（`TopNav` 已登出），但页面仍显示 `wrongTab: "错题复盘 (4)"`、`vocabTab: "生词本 (1)"`；整页重载后才变为 `错题复盘 (0)`、`生词本 (0)`。
  - `/practice/cet4-2025-12-1` 点击退出 800ms 后实测：`hasLoginLink: true`（`TopNav` 已登出），但仍显示 `afterLogoutNoReload: "答题卡 1/55"`。
- **疑似根因定位**：
  - `src/components/layout/TopNav.tsx`（L83-86）登出后仅调用 `window.dispatchEvent(new Event("cet4-auth-changed"))` 与 `router.refresh()`。
  - `src/components/review/ReviewClient.tsx`（L55-56）仅在首次挂载时用 `useState(initialWrongs)` / `useState(initialVocab)` 初始化，未监听 `initialWrongs` / `initialVocab` / `initialStats` 变化或在登出时重载。
  - `src/components/practice/PracticePaperClient.tsx`（L68-98）的 `useEffect` 未订阅 `"cet4-auth-changed"` 事件来重拉 `/api/me/paper` 与重置工作台状态。
- **验收断言（给修复 Agent 跑）**：在已登录状态停留在 `/review` 页面（至少有 1 条错题），点击 `header button:has-text("退出")` 后 2 秒内不刷新页面，断言页面出现 `错题复盘 (0)` 且不再包含原账号错题卡片。

---

### [BUG-005] [P1] 仔细阅读勾选选项 / 点击「译」/ 划掉排除后按快捷键 `F` 标旗失效（`focusedQuestionId` 未同步）
- **环境**：local & Workers | Viewport: 1440×900 | Mode: study
- **复现 URL**：`http://localhost:3000/practice/cet4-2025-12-1?part=reading` & `https://cet4.suobai.dpdns.org/practice/sample-cet4?part=reading`（Section C）
- **前置状态**：刚切换到仔细阅读单元（`focusedQuestionId` 为 `null`）
- **复现步骤**：
  1. 切换至 `Section C` 仔细阅读。
  2. 点击第 46 题选项 `A`（或点击划掉排除图标 `Strikethrough`、题干「译」按钮）。
  3. 立即按下键盘快捷键 `F`。
- **预期**：第 46 题（用户正在操作的当前题）应立即标旗，底部栏显示 `标记 1`。
- **实际**：按下 `F` 键无任何响应，仍为 `标记 0`；只有先点击题目卡片空白处触发外层 `div` 的 `onClick` 后再按 `F`，才会变为 `标记 1`。
- **证据**：
  - 本地与线上双端复测结果一致：`flaggedAfterFWithoutCardClick: 0`，随后点击卡片空白处再按 `F` 才变为 `flaggedAfterFWithCardClick: 1`。
- **疑似根因定位**：
  - `src/components/practice/TokenReader.tsx`（L1612-1640 选项区、L1691 选项译文按钮、L1721 排除按钮、L1802-1808 长篇匹配按钮）均调用了 `e.stopPropagation()`，阻止事件冒泡到题目卡片外层 `div`（L1281 `onClick={() => onFocusQuestion(q.id)}`），且交互函数内部未调用 `onFocusQuestion(q.id)`。
  - `src/components/practice/PracticeWorkspace.tsx`（L858-859、L1078）切篇时将 `focusedQuestionId` 置为 `null`，且 `!focusedQuestionId` 时忽略 `F` 键。
- **验收断言（给修复 Agent 跑）**：打开 `/practice/cet4-2025-12-1?part=reading`，点击 `Section C` 后直接点击 `button[aria-label="选择选项 A"]`，随后 `page.keyboard.press('f')`，断言 `button:has-text("标记 ")` 文本包含 `标记 1`。

---

### [BUG-006] [P1] 本地 `pnpm build` 未注入 `AUDIO_BASE_URL` 时首页「有音频」筛选仅显示 1 套（静态构建与运行时配置脱节）
- **环境**：local | Viewport: 1440×900 | Mode: —
- **复现 URL**：`http://localhost:3000/`
- **前置状态**：本地按标准流程 `pnpm build` 后，运行时注入 `AUDIO_BASE_URL=https://audio.suobai.dpdns.org` 启动 `pnpm start`
- **复现步骤**：
  1. 不设 `AUDIO_BASE_URL` 执行 `pnpm build`。
  2. 设置 `AUDIO_BASE_URL=https://audio.suobai.dpdns.org` 启动 `pnpm start`。
  3. 访问首页 `/` 查看类型筛选条中的「有音频 (...)」数量，再直接访问 `/practice/cet4-2025-12-1?part=listening` 验证音频是否实际可播。
- **预期**：既然本地与 Workers 都依赖 `content/audio-manifest.json`（及运行时 `AUDIO_BASE_URL`），首页「有音频」筛选不应因构建期未带环境变量而误判为仅 1 套。
- **实际**：首页类型筛选显示 `有音频 (1)`（仅含本地自带 `audio.wav` 的 `sample-cet4`），而线上 Workers 同一代码显示 `有音频 (26)`；但同一本地服务下进入 `cet4-2025-12-1` 却可以正常加载并播放 `https://audio.suobai.dpdns.org/cet4/2025-12-1/audio.m4a`。
- **证据**：
  - 本地首页筛选输出：`"有音频 (1)": { "cardCount": 1, "badgeText": "显示 1 / 38 套" }`；线上首页输出：`"有音频 (26)": { "cardCount": 26, "badgeText": "显示 26 / 38 套" }`。
  - 检查构建产物 `src/generated/papers-manifest.json`：`cet4-2025-12-1` 字段为 `"completeness": "full"`，但 `"audio": { "status": "missing", "url": null }`。
- **疑似根因定位**：
  - `scripts/build-content.ts`（L205、L240-244）在构建期调用 `resolvePaperAudio(paper.id)` 读取 `process.env.AUDIO_BASE_URL` 并静态写入 `src/generated/papers-manifest.json`；
  - `src/app/page.tsx`（L9 `force-static`）直接将构建期 manifest 传给 `src/components/home/PaperLibraryClient.tsx`（L167 `p.audio.status !== "ok"`），无法反映运行时 `AUDIO_BASE_URL`（或 `content/audio-manifest.json` 中已登记远程音轨的事实）。
- **验收断言（给修复 Agent 跑）**：未设置 `AUDIO_BASE_URL` 执行 `pnpm build` 后携带 `AUDIO_BASE_URL=https://audio.suobai.dpdns.org` 启动服务，访问 `/` 时筛选按钮「有音频」应与线上一致显示 26 套（或由 `PaperLibraryClient` 结合 `/api/papers` 运行时音频状态更新计数）。

---

### [BUG-007] [P1] 点词查词遇到词典未收录专名或生僻词时，MyMemory 兜底返回无关乱码中文并被持久化缓存
- **环境**：local | Viewport: 1440×900 | Mode: study
- **复现 URL**：`http://localhost:3000/api/dict?word=ChatGPT` 与 `http://localhost:3000/api/dict?word=Xylophoniaz`
- **前置状态**：`dict_cache` 中无该词缓存
- **复现步骤**：
  1. 点击或请求 `/api/dict?word=ChatGPT` 及 `/api/dict?word=Xylophoniaz`。
  2. 观察接口返回值与 `WordPopover` 展示内容。
- **预期**：当 `dictionaryapi.dev` 与 `youdao` 均无词条且未命中离线词库时，应返回 `status: "not-found"`，在 `WordPopover` 展示「词典未收录，可手动填写释义加入生词本」输入框，避免污染词典缓存。
- **实际**：`fetchMyMemoryGloss` 返回了完全无关的机器翻译幻觉文本（如 `ChatGPT` 返回 `"姜瓷上前安慰不是，原地待着也不是。"`，`Xylophoniaz` 返回 `"木音症"`），接口仍标记 `status: "ok"` 并写入本地 `dict_cache` 表，导致弹窗展示错误中文释义且隐藏了手动释义输入框。
- **证据**：
  - `GET /api/dict?word=ChatGPT` → `200`, `{"word":"chatgpt","zhSummary":"姜瓷上前安慰不是，原地待着也不是。","source":"mymemory-v2","status":"ok"}`
  - `GET /api/dict?word=Xylophoniaz` → `200`, `{"word":"xylophoniaz","zhSummary":"木音症","source":"mymemory-v2","status":"ok"}`
- **疑似根因定位**：
  - `src/lib/dict/service.ts`（L202-220、L391-401、L417-418、L446-473）在有道查词未命中后回退至 `fetchMyMemoryGloss`，仅以 `HAS_CJK.test(cleaned)`（L166）和 `text !== word` 判断有效性，将不可靠的机翻幻觉标记为 `status: "ok"` 并写入 `dict_cache`。
- **验收断言（给修复 Agent 跑）**：请求 `/api/dict?word=ChatGPT` 与 `/api/dict?word=Xylophoniaz`，不得返回无关中文小说句等幻觉（应回落为 `status: "not-found"` 或仅在 `dictionaryapi` 有英文释义/权威译文时才写入 `dict_cache`）。

---

### [BUG-008] [P1] 选词填空（`banked_cloze`）通过顶部备选词库再次点击已选词条无法取消选中
- **环境**：local & Workers | Viewport: 1440×900 | Mode: study
- **复现 URL**：`http://localhost:3000/practice/sample-cet4?part=reading` & `https://cet4.suobai.dpdns.org/practice/cet4-2025-12-1?part=reading`
- **前置状态**：处于选词填空（Section A）且尚未提交本篇
- **复现步骤**：
  1. 点击原文中第 `26` 空激活该空，点击备选词库 `A) briefly`（填入 `26A. briefly`）。
  2. 再次点击第 `26` 空，再点击已高亮的备选词库 `A) briefly` 尝试取消选择。
- **预期**：再次点击当前空已选中的词条（或点击高亮词条）应清除第 `26` 空的作答恢复为空白 `26____`，或在弹窗提供明确的「清除本题」按钮。
- **实际**：再次点击 `A) briefly` 后第 `26` 空仍保持 `26A. briefly`，无法通过词库卡片取消选中，必须到右侧题目区操作 `<select>` 下拉框选回 `-- 选择词库选项 --` 才能清空。
- **证据**：
  - 本地与线上双端实测：`blank26AfterFill: "26A. briefly"` → 点击空 `26` 后再点 `A)` → `blank26AfterClickBankAgain: "26A. briefly"`；仅 `<select>.selectOption('')` 后恢复为 `"26____"`。
- **疑似根因定位**：
  - `src/components/practice/PracticeWorkspace.tsx`（L824-826）`handleSelectAnswer` 直接覆盖 `answers[questionId] = key`，未支持同值反选清空；
  - `src/components/practice/TokenReader.tsx`（L1172-1198）备选词库点击后无条件调用 `onSelectAnswer` 并自动跳往下一空。
- **验收断言（给修复 Agent 跑）**：在选词填空页点击空 `26` 并点击词库 `A)` 后再点空 `26` 并点击 `A)`，空 `26` 按钮文本应恢复为 `26____`。

---

### [BUG-009] [P1] 游客注册合并账号未迁移本地未交卷草稿，且退出登录后 `localStorage` 残留「最近练习」位置与学习模式偏好
- **环境**：local（代码层面线上同理） | Viewport: 1440×900 | Mode: study
- **复现 URL**：`http://localhost:3000/login` 与 `http://localhost:3000/`
- **前置状态**：新游客在 `cet4-2025-12-1` `r-sec-c-2` 勾选 1 题未交卷（写入 `cet4-draft:<guestId>:...`），随后在 `/login` 注册账号并退出
- **复现步骤**：
  1. 游客状态下在 `cet4-2025-12-1` 未交卷勾选题目（形成本地草稿与 `cet4-last-position`）。
  2. 前往 `/login` 注册新账号并自动合并游客记录。
  3. 点击「退出」后访问 `/` 与 `/practice/cet4-2025-12-1`。
- **预期**：注册合并时将当前游客尚未提交的本地草稿一并迁入账号，退出登录后彻底清理本地全局状态（不保留上一账号的「最近练习 / 上次练到这里」提示与草稿残留）。
- **实际**：服务端合并了数据库记录（错题/已交卷/生词），但 `localStorage` 中的游客草稿键 `cet4-draft:<guestId>:...` 未迁移到新账号 `userId` 下；退出登录后，新游客虽然看新 `userId` 下的空白草稿（`0/55`），但 `localStorage` 中仍残留旧账号的 `cet4-draft:<oldUserId>:...` 及全局 `cet4-last-position`、`cet4-last-paper`、`cet4-mode:*`、`cet4-paper-mode:*`。
- **证据**：
  - 实测登出后 `localStorage` `cet4-draft:*` 仍同时存在旧账号与新游客两个键：`["cet4-draft:77f5352f-85a9-43af-83ce-29bd67d57b6e:...", "cet4-draft:578237c6-e081-41e9-875f-0147fea4f03a:..."]`。
- **疑似根因定位**：
  - `src/components/auth/AuthForm.tsx`（L72-95）登录/注册成功前未将当前游客 `cet4-draft:<guestId>:*` 迁移或交由工作台读取；
  - `src/components/layout/TopNav.tsx`（L79-92）退出登录时未清理上一用户的 `cet4-draft:*`、`cet4-last-position`、`cet4-last-paper` 及模式记忆键。
- **验收断言（给修复 Agent 跑）**：已登录用户在刷题页勾选题目并产生 `cet4-last-position` 后点击「退出」，访问 `/` 不应再显示「最近练习」横幅，且 `localStorage` 不保留上一账号的 `cet4-draft:*` 键值。

---

### [BLOCKED / 已知] 线上 Cloudflare Workers `/api/dict` 尚未部署 PR #27，弯引号及未缓存词缺失中文释义
- **环境**：Workers | Viewport: 1440×900 | Mode: study
- **复现 URL**：`https://cet4.suobai.dpdns.org/api/dict?word=student%E2%80%99s`、`https://cet4.suobai.dpdns.org/api/dict?word=don%E2%80%99t`、`https://cet4.suobai.dpdns.org/api/dict?word=university`
- **现状说明**：线上 Workers 仍运行 PR #27 部署前版本，实测 `student’s`、`don’t`、`city's` 返回 `source: "offline-miss"`（`zhSummary: ""`），`university`、`studies`、`stopped` 返回 `source: "dictionaryapi"` 但 `zhSummary: ""`。本地 `main`（`1dc713d`）已通过 PR #27 修复（`dictionaryapi+youdao`，实测 327–336 ms 返回完整中英释义），待重新部署 Workers 后复验。

---

### [BUG-010] [P2] 移动端 `390×844` 视口下顶部导航栏 `TopNav` 全站横向溢出，已登录时用户名与「退出」按钮被裁切出屏幕
- **环境**：local & Workers | Viewport: 390×844 | Mode: all
- **复现 URL**：`http://localhost:3000/`、`https://cet4.suobai.dpdns.org/`、`/practice/cet4-2025-12-1`、`/review`、`/login`
- **前置状态**：视口宽度设为 `390×844`（游客态或已登录态）
- **复现步骤**：
  1. 在 `390×844` 移动端视口打开首页 `/`、刷题页 `/practice/cet4-2025-12-1`、复盘页 `/review`、登录页 `/login`。
  2. 检查 `document.documentElement.scrollWidth > window.innerWidth` 及顶部导航栏元素边界；再注册登录后查看已登录状态顶栏。
- **预期**：移动端全站无横向滚动条（`scrollWidth <= 390`），顶部导航栏所有按钮（含「登录」及已登录用户名/「退出」）均完整处于 `0..390px` 视口内。
- **实际**：游客态下全站所有页面的 `document.documentElement.scrollWidth` 均为 `416 > 390`（`TopNav` 溢出 `26px`，「登录」按钮位于 `left: 352, right: 416` 被裁切）；已登录态（如昵称 `四级冲刺小能手`）下 `scrollWidth` 扩大到 `518 > 390`，用户名（`352..454`）与「退出」按钮完全落到屏幕右侧外，手机端用户几乎无法点击退出登录。
- **证据**：
  - 全局哨兵输出（local & workers 全页面一致）：`vw: 390, docScrollW: 416, hasHorizontalOverflow: true, headerScrollW: 416`，`登录` item `left: 352, right: 416, overflowsViewport: true`。
  - 登录后本地 `390×844` 实测：`vw: 390, docScrollW: 518, headerScrollW: 518`，昵称 `四级冲刺小能手` `left: 352, right: 454`。
- **疑似根因定位**：
  - `src/components/layout/TopNav.tsx`（L123-207）单行 Flex 布局同时给左侧品牌 Logo（`123px`）、中间 `<nav>` 三个链接（`194px`）和右侧登录区（`64px+`）都设置了 `shrink-0`，且内边距与间距之和超出 `390px`。
- **验收断言（给修复 Agent 跑）**：在 `390×844` 视口下分别以游客态和已登录态访问 `/`、`/practice/cet4-2025-12-1`、`/review`、`/login`，均满足 `document.documentElement.scrollWidth <= window.innerWidth` 且 `header button, header a` 的 `getBoundingClientRect().right <= 390`。

---

### [BUG-011] [P2] 全站缺少 `favicon.ico`，每次页面加载均产生 `404` 控制台报错
- **环境**：local & Workers | Viewport: 1440×900 & 390×844 | Mode: all
- **复现 URL**：`http://localhost:3000/` 及 `https://cet4.suobai.dpdns.org/`（全站任意路由）
- **前置状态**：无
- **复现步骤**：
  1. 打开浏览器控制台访问 `http://localhost:3000/` 或 `https://cet4.suobai.dpdns.org/`。
- **预期**：页面加载零 `console.error`、零 404 资源请求。
- **实际**：浏览器自动请求 `/favicon.ico` 返回 `HTTP 404`，每次页面导航均在控制台打印 `Failed to load resource: the server responded with a status of 404`。
- **证据**：
  - `curl -sI https://cet4.suobai.dpdns.org/favicon.ico` → `HTTP/2 404`
  - Playwright `console.error` 监听全站页面均捕获 `Failed to load resource: the server responded with a status of 404`。
- **疑似根因定位**：
  - 仓库中无 `src/app/favicon.ico` / `src/app/icon.*` / `public/favicon.ico`，且 `src/app/layout.tsx`（L6-9）`metadata` 未声明 `icons`。
- **验收断言（给修复 Agent 跑）**：访问 `/`，`GET /favicon.ico`（或配置的 `icon`）返回 `200`，且页面加载期间 `console.error` 为 0。

---

## 三、建议修复分批方案（互不冲突 PR 批次）

为便于后续编程 Agent 并行/串行交付且不相互冲突，建议按模块拆分为 **3 个独立小 PR**：

### PR 批次 1：身份认证、草稿与状态隔离修复（含 P0 + P1）
- **包含 Bug**：BUG-001（并发签发多 `cet4_guest` Cookie）、BUG-003（本地生产启动缺 `AUTH_SECRET`）、BUG-004（退出登录页内状态不刷新）、BUG-009（登出残留 `localStorage` 与注册草稿迁移）
- **涉及范围**：`src/lib/auth/secret.ts`、`src/app/api/auth/me/route.ts`、`src/app/api/papers/**`、`src/app/api/me/paper/route.ts`、`src/components/layout/TopNav.tsx`、`src/components/practice/PracticePaperClient.tsx`、`src/components/review/ReviewClient.tsx`、`src/components/auth/AuthForm.tsx`、`scripts/start-local.ps1`
- **关键动作**：
  1. 统一游客 Cookie 签发入口（仅 `/api/auth/me` 或由 `PracticePaperClient` 先串行确认身份后再并行拉取试卷与进度，去掉非鉴权读接口竞态签发与 `/api/me/paper` 的 60s 私有缓存）。
  2. 退出登录时清理上一用户本地全局定位/草稿缓存，并让 `ReviewClient` 同步 props、`PracticePaperClient` 监听 `cet4-auth-changed` 彻底重置。
  3. 完善本地启动脚本默认本地密钥注入或非托管部署回退策略。

### PR 批次 2：刷题交互与提交流程校验修复（含 P0 + P1）
- **包含 Bug**：BUG-002（空交卷弹窗与 `/api/attempts` 400 冲突）、BUG-005（`F` 键标旗失效）、BUG-008（选词填空备选词库再次点击无法取消）
- **涉及范围**：`src/components/practice/PracticeWorkspace.tsx`、`src/components/practice/TokenReader.tsx`、`src/app/api/attempts/route.ts`
- **关键动作**：
  1. 对齐空交卷前后端逻辑（前端禁用/拦截空交卷，或允许 `scope === unit` 空交卷时切换为仅查看解析态而不报错）。
  2. 在 `TokenReader` 选项点击/排除/译文按钮内调用 `onFocusQuestion(q.id)`，并在切篇时默认聚焦首题以保证快捷键 `F` 随时可用。
  3. 支持选词填空点击已选词条反选清空。

### PR 批次 3：点词兜底、构建期音频清单、移动端顶栏与站点图标（含 P1 + P2）
- **包含 Bug**：BUG-006（本地构建未设 `AUDIO_BASE_URL` 导致「有音频」筛选少计数）、BUG-007（MyMemory 机翻幻觉污染缓存）、BUG-010（移动端 `390×844` `TopNav` 溢出）、BUG-011（缺少 `favicon.ico`）
- **涉及范围**：`src/lib/dict/service.ts`、`scripts/build-content.ts`、`src/components/home/PaperLibraryClient.tsx`、`src/components/layout/TopNav.tsx`、`src/app/icon.svg`（或 `favicon.ico`）
- **关键动作**：
  1. `service.ts` 去除不可靠的纯 MyMemory 无英文词条兜底（或限制其不可写入 `dict_cache`），让未收录专名正常进入 `not-found` 手动输入。
  2. `PaperLibraryClient` 从 `/api/papers` 合并运行时音频状态，或在 manifest 中同步标记远程音频条目。
  3. 优化 `TopNav` 在 `<640px` 下的字号/间距/Logo 副标题与用户名 `max-w` 折叠，确保 `390px` 下零横向滚动。
  4. 新增 `src/app/icon.svg`（或 `favicon.ico`）消除全站 404，并安排发布 PR #27 至 Cloudflare Workers 解除线上查词 BLOCKED。
