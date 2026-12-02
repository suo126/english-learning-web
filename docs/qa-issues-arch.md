# CET-4 Studio 产品与 UX 架构走查问题清单（模拟真实大学生四级备考视角）

> **走查角色**：Senior Product Manager & UX Architect（模拟备考四级的中国大学生日常刷题、精听、模考、错题复盘全链路）  
> **走查范围**：`apps/cet4-studio/src/` 核心交互层、状态持久化、判分与复盘链路，结合卷库现存 38 套试卷（2020–2025 真题 + 1 套 2026 示例模拟卷）实际数据结构。  
> **问题分布**：共 **8** 个高影响 GitHub 风格 Issue（`P0` × 3、`P1` × 4、`P2` × 1）。

---

## 优先级总览

| 编号 | 级别 | 标题 | 核心模块 |
| :--- | :---: | :--- | :--- |
| **#1** | `P0` | 听力 8 个单元共用整卷 `audio.mp3` 且无分段偏移时，切单元强行暂停并归零至 `0:00` | `ListeningPlayer` / `PracticeWorkspace` |
| **#2** | `P0` | `WordPopover` 缺失点击冒泡拦截，点“发音/输释义/加入生词本”瞬间关窗；选项文本无法查词 | `WordPopover` / `PracticeWorkspace` / `TokenReader` |
| **#3** | `P0` | 单模块刷题「交卷并判分」硬编码 `scope: "full"` 且无漏题拦截，未做题全判错并污染错题本 | `PracticeWorkspace` / `cet4.ts` / `/api/attempts` |
| **#4** | `P1` | `localStorage` 空草稿覆盖 SQLite 历史记录致「回看原题」丢误选答案；「重做」漏清作文/翻译 | `PracticeWorkspace` / `ReviewClient` |
| **#5** | `P1` | 「考试模式」缺少四级倒计时与防剧透护栏：可一键切复盘态看答案、写作/翻译未禁查词 | `PracticeWorkspace` / `WritingView` / `TranslationView` |
| **#6** | `P1` | 38 套历年真题卷库缺乏年份/状态/音频筛选，顶栏「刷题台」写死跳回 2026 示例模拟卷 | `app/page.tsx` / `layout.tsx` / `TopNav` |
| **#7** | `P1` | 选词填空“备选词库”未吸顶且强依赖 `<select>` 盲选；底部 55 题答题卡无听力/阅读分区 | `TokenReader` / `TokenizedText` / `PracticeWorkspace` |
| **#8** | `P2` | 复盘闭环断层：18 套真题写作/翻译露出“二期规划”工程文案、`AiExplainBox` 未渲染 Markdown 且不回显缓存、错题本缺多维筛选 | `WritingView` / `TranslationView` / `AiExplainBox` / `ReviewClient` |

---

## Issue #1 `[P0]` 听力 8 个单元共用整卷 25 分钟 `audio.mp3` 且无分段时间戳时，切换单元强制暂停并倒回 `0:00`，整套真题听力基本不可用

- **Labels**：`P0-blocker` `bug` `listening` `ux`
- **涉及代码位置**：
  - `apps/cet4-studio/src/components/practice/ListeningPlayer.tsx#L85-L103`
  - `apps/cet4-studio/src/components/practice/ListeningPlayer.tsx#L135-L152`
  - `apps/cet4-studio/src/components/practice/PracticeWorkspace.tsx#L526-L550`、`#L569-L584`

### 真实学生痛点
实测卷库 38 套卷中，**25 套历年真题（含最新 2025 年 6 月卷）均为整卷单文件 `audio.mp3`（约 25 分钟），且 8 个听力单元均未配置 `audioStartMs` / `audioEndMs`**。  
大学生刷四级听力时，音频是按真题考场节奏连续播放的：听完 News Report 1（第 1–2 题），录音念完停顿间隙，学生立刻点击顶部切换至 News Report 2 预览第 3–4 题选项。  
但在当前实现中，只要切到下一个单元，**音频立刻被强行暂停并倒回 `0:00`（开场 Directions）**。学生每切一个单元就得在 25 分钟进度条里盲拖重新找进度，整套 8 个单元要手动找 7 次进度；点击底部答题卡切听力题号也会触发同样的归零暂停，真实整套听力根本无法连贯完成。

### 根因分析
1. `ListeningPlayer.tsx#L90-L103` 中，8 个单元因为都没有 `unit.audioFile` 和 `audioStartMs/audioEndMs`，均计算出相同的 `audioSrc`（指向 `audio.mp3`）以及 `sliceStartSec = 0`、`sliceEndSec = null`。
2. `ListeningPlayer.tsx#L135-L152` 的 `useEffect` 监听了 `[unit.id, audioSrc, sliceStartSec, isReview, hasAudio]`，只要 `unit.id` 变化就会无条件执行：
   ```ts
   audio.pause();
   if (audio.readyState >= 1) {
     audio.currentTime = sliceStartSec; // 直接归零到 0:00
   }
   setIsPlaying(false);
   setCurrentSec(sliceStartSec);
   ```
3. 甚至在同一单元内切换 `做题态 <-> 复盘态`（改变 `isReview`），也会命中该 `useEffect` 依赖并强行掐断音频并归零。

### 高杠杆修复方案
1. **区分“共享整卷无分段音频”与“独立分轨/切片音频”**：
   - 计算 `isSharedUnsegmented = !unit.audioFile && unit.audioStartMs === undefined && unit.audioEndMs === undefined`。
   - 将“重置播放状态”与“重置单元局部 UI 状态（`peekedIds`/`highlightedSentenceIds`/`blindMask`）”拆为两个独立的 `useEffect`：仅当 `audioSrc` 变化或存在显式 `sliceStartSec` 切片变更时才暂停/跳转；在 `isSharedUnsegmented` 模式下切换 `unit.id` 或切换 `isReview` 时，**保持 `<audio>` 连续播放、不暂停、不重置 `currentTime`**。
2. **提供“整卷 25 题连播视图”开关（或记住当前音轨播放位置）**：
   - 在共享整卷模式下，允许学生在右侧一屏连续滚动预览/作答全部 1–25 题（更贴近真实考场边听边提前扫下一段选项的习惯），并支持按单元手动打“快速定位书签”（持久化至 `localStorage`）。

---

## Issue #2 `[P0]` 点词查词弹窗 `WordPopover` 未拦截点击事件冒泡，导致点发音、输自定义释义、点“一键加入生词本”瞬间关窗；且选项区无法查词

- **Labels**：`P0-blocker` `bug` `vocabulary` `ux`
- **涉及代码位置**：
  - `apps/cet4-studio/src/components/practice/PracticeWorkspace.tsx#L348-L353`、`#L607-L612`
  - `apps/cet4-studio/src/components/practice/WordPopover.tsx#L137-L162`、`#L240-L246`、`#L258-L285`
  - `apps/cet4-studio/src/components/practice/TokenReader.tsx#L434-L436`
  - `apps/cet4-studio/src/components/practice/ListeningPlayer.tsx#L908-L910`

### 真实学生痛点
「点词查词 + 一键入生词本」是 CET-4 Studio 精读体验的核心卖点，但实测在弹窗内做任何交互都会立刻闪退关闭：
1. 点击 **「一键加入生词本」**：弹窗直接瞬间消失，学生完全看不到“保存中 / 已加入生词本”状态反馈，以为点击失效而反复重查重加。
2. 点击 **发音按钮（喇叭图标）**：刚出声弹窗就关了，想再听一遍发音还得重新点词。
3. 遇到离线词典未收录的变形词（如 `unprecedentedly`），想在 **“输入中文释义...”输入框** 里打字：鼠标刚点进输入框聚焦，弹窗就立刻消失，**根本无法输入**！
4. 另外，四级阅读与听力的核心高频词大量集中在 **A/B/C/D 选项** 中（例如态度题里的 *skeptical / indifferent / pragmatic*），但学生在选项里点英文单词毫无反应。

### 根因分析
1. `PracticeWorkspace.tsx#L348-L353` 在最外层容器绑定了全局关闭监听：
   ```tsx
   <div onClick={() => { if (selectedWord) setSelectedWord(null); }}>
   ```
   而 `<WordPopover>` 渲染在该 `<div>` 内部（`#L607-L612`），`WordPopover.tsx#L138` 的根节点 `<div role="dialog">` **没有绑定 `onClick={(e) => e.stopPropagation()}`**，内部按钮和 `<input>` 也均未阻止冒泡，导致弹窗内任意点击都会冒泡触发 `setSelectedWord(null)` 立即卸载组件。
2. `TokenReader.tsx#L434-L436` 与 `ListeningPlayer.tsx#L908-L910` 渲染选项文本时直接输出纯文本 `{opt.text}`，未复用 `<TokenizedText>`。

### 高杠杆修复方案
1. 在 `WordPopover.tsx#L138` 外层容器添加 `onClick={(e) => e.stopPropagation()}`，并改用标准的 `pointerdown` 外部点击检测（`ref.contains(e.target)`），避免文本划选释放鼠标时误关弹窗。
2. 弹窗加入生词本失败时补充显式错误提示（当前 `WordPopover.tsx#L124` 非 2xx 时静默失败）。
3. 在复盘态（`isReview`）下，将阅读与听力选项的 `{opt.text}` 替换为 `<TokenizedText>`（做题态保留整行点击选答案，不与选答案冲突；或在做题非考试模式下提供 Alt/双击查词）。

---

## Issue #3 `[P0]` 单模块专项刷题点击「交卷并判分」硬编码 `scope: "full"` 且无漏题确认，未做题目全被判错并向错题本灌入几十条“未答”垃圾记录

- **Labels**：`P0-blocker` `bug` `scoring` `review`
- **涉及代码位置**：
  - `apps/cet4-studio/src/components/practice/PracticeWorkspace.tsx#L288-L314`、`#L650-L669`
  - `apps/cet4-studio/src/lib/scoring/cet4.ts#L38-L85`、`#L100-L106`
  - `apps/cet4-studio/src/app/api/attempts/route.ts#L86-L136`
  - `apps/cet4-studio/src/app/page.tsx#L183-L220`

### 真实学生痛点
首页每张试卷卡片专门提供了 **「阅读 (30题)」「听力 (25题)」「写作」「翻译」** 四个分模块入口（`app/page.tsx#L183-L220`），大学生日常碎片备考最常用的场景就是“今晚只刷 1 篇仔细阅读（5 题）或只刷阅读部分（30 题）”。  
但学生做完 30 道阅读题后，点击底部唯一的「交卷并判分」按钮：
1. 系统没有任何“还有 25 题未答”的提示，直接按整卷 55 题交卷；
2. 没碰过的 25 道听力题全部被判错，并以 **`我的误选：未答`** 批量塞进错题本，把学生真正做错的 3 道阅读题彻底淹没；
3. 成绩横幅与首页卡片打出 `客观题正确 27 / 55 题（正确率 49%）· 估分 348 分`，完全失真且打击心态；
4. 若学生是从首页点「写作」或「翻译」进来写完一篇作文顺手点交卷，**55 道空白客观题瞬间全进错题本**！

### 根因分析
1. 后端判分引擎 `scoring/cet4.ts#L44-L49` 其实已经完整支持了 `scope: "full" | "listening" | "reading" | unitId`，但前端 `PracticeWorkspace.tsx#L296` 却写死了 `scope: "full"`。
2. `api/attempts/route.ts#L98-L126` 遍历 `report.items` 时，没有区分“答错”和“未作答（`userAnswer === "未答"`）”，一视同仁写入 `wrong_questions` 表并将 `wrongCount + 1`、`status = "unresolved"`。
3. `scoring/cet4.ts#L106` 在单模块场景下也会把总分粗暴算成 `Math.round(combinedRatio * 710)`。

### 高杠杆修复方案
1. **交卷前智能判定范围 + 漏题确认弹窗**：
   - 点击「交卷并判分」时，若存在未答题，弹出轻量确认框，按实际作答情况给出明确选项：
     - **「仅判当前篇（如 Section C Passage 1，5题）」**（`scope: activeUnitId`）
     - **「仅判当前模块（如阅读，30题）」**（`scope: activePart`）
     - **「整卷交卷（55题，含 25 题未答）」**（`scope: "full"`）
   - 若当前在写作/翻译页且客观题 0 作答，提供「仅保存作文/翻译并进入复盘」而不触发客观题判分。
2. **保护错题本纯净度**：
   - `api/attempts/route.ts#L98` 同步错题本时，跳过 `userAnswer === "未答"`（或在确认框默认取消勾选“将未答题记入错题本”），防止未做题目污染错题本。
3. **专项成绩准确展示**：
   - 当 `scope !== "full"` 时，成绩横幅与首页卡片明确显示专项标识（如 `阅读专项 27/30 · 折合 223.7/248.5`），不再误导性地展示整卷 `710` 总分。

---

## Issue #4 `[P1]` 本地草稿与 SQLite 历史作答同步存在竞态与覆盖缺陷：空草稿覆盖历史记录导致「错题本→回看原题」丢失误选答案，「重做」漏清作文/翻译

- **Labels**：`P1-high` `bug` `state-management`
- **涉及代码位置**：
  - `apps/cet4-studio/src/components/practice/PracticeWorkspace.tsx#L93-L151`
  - `apps/cet4-studio/src/components/practice/PracticeWorkspace.tsx#L168-L226`
  - `apps/cet4-studio/src/components/practice/PracticeWorkspace.tsx#L316-L326`
  - `apps/cet4-studio/src/components/review/ReviewClient.tsx#L369-L375`

### 真实学生痛点
1. **从错题本点击「回看原题」后看不到自己当年选了什么**：学生做完卷 A 交卷后，过几天点了「重做」清空准备二刷，或者仅打开过卷 A 没作答就离开——此时 `localStorage` 已存了一份空草稿 `{ answers: {} }`。之后在错题本点「回看原题」（`/practice/paperA?unit=...&q=...&mode=review`）进入复盘态，页面上**所有题都显示未选**，看不到自己曾经的红字误选项。
2. **点击「重做」清空不彻底**：弹窗提示“确定清空当前作答记录重新做一遍吗？”，确认后客观题清空了，但切到写作和翻译页一看，**上次写的作文和译文还留在输入框里**。
3. **同卷 URL 参数跳转不生效**：`PracticeWorkspace` 只在首次挂载时读取 `searchParams` 初始化 `activePart / activeUnitId / mode / focusedQuestionId`，在同试卷内通过浏览器前进/后退或带参链接跳转不会更新视图。

### 根因分析
1. `PracticeWorkspace.tsx#L217-L226` 的持久化 `useEffect` 没有 `isHydrated` 护栏，在首次挂载以及 `handleReset` 清空后都会立刻把 `{ answers: {}, eliminated: {}, writingText, translationText }` 写回 `localStorage`（让 `handleReset` 第 325 行的 `localStorage.removeItem(storageKey)` 下一帧就失效！）。
2. `PracticeWorkspace.tsx#L170-L185` 只要检测到 `savedRaw` 存在就直接 `return`，跳过 `#L190-L213` 的 `latestAttempt` 回填，即使 `savedRaw` 里 `answers` 是空对象且当前处于 `mode=review`。
3. `handleReset`（`#L316-L326`）漏掉了 `setWritingText("")` 和 `setTranslationText("")`。

### 高杠杆修复方案
1. 增加 `hydratedRef` 标记，未完成首帧水合前不写入 `localStorage`；且当 `answers`、`eliminated`、`writingText`、`translationText` 全为空时改为 `removeItem(storageKey)` 而非写入空 JSON。
2. 明确状态优先级：当通过 `?mode=review` 从错题本深链进入、且本地草稿无对应作答时，优先回填 `latestAttempt` 的作答快照，保证学生能看到自己当时的误选项（红框）与正确答案（绿框）对照。
3. `handleReset` 补齐 `setWritingText("")`、`setTranslationText("")` 并阻止空态回写；监听 `searchParams` 变化以同步深链定位。

---

## Issue #5 `[P1]` 「考试模式」流于形式：无四级标准倒计时、刷新即归零、可一键切「复盘态」直接剧透答案，且写作/翻译页未禁用查词

- **Labels**：`P1-high` `ux` `exam-mode`
- **涉及代码位置**：
  - `apps/cet4-studio/src/components/practice/PracticeWorkspace.tsx#L158`、`#L228-L235`、`#L428-L451`、`#L586-L604`
  - `apps/cet4-studio/src/components/practice/WritingView.tsx#L64-L68`
  - `apps/cet4-studio/src/components/practice/TranslationView.tsx#L81-L87`
  - `apps/cet4-studio/src/components/practice/ListeningPlayer.tsx#L135-L152`

### 真实学生痛点
大学生在考前冲刺阶段最看重「全真模拟（考试模式）」，用来卡时间练节奏（四级总时长 125 分钟：写作 30min + 听力 25min + 阅读 40min + 翻译 30min）。但当前的「考试模式」存在四个明显破功点：
1. **没有倒计时，也没有刷新持久化**：计时器只是从 `00:00` 往上累加，不小心按一下 F5 刷新页面直接变回 `00:00`，模考耗时数据全丢。
2. **零门槛切换「复盘态」**：在考试模式工具栏右侧直接并排放着「复盘态」按钮，手滑误点一下整套题的答案、解析和听力原文瞬间全剧透，连个二次确认都没有。
3. **写作与翻译页“漏网”允许查词**：阅读和听力在考试模式下禁用了点词查词，但切到写作页发现题干里每个英文词仍然可以点击弹词典查词。
4. **考试模式下音频控制无约束**：仍允许无限拖动进度条、0.75x 变速和手动 A-B 复读，与真实四级听力“只播一遍、不可回听”相去甚远。

### 根因分析
1. `PracticeWorkspace.tsx#L158` `elapsedSec` 纯内存态且无倒计时阈值；`#L441` 模式切换按钮直接 `onClick={() => setMode(m.id)}` 无状态机守卫。
2. `PracticeWorkspace.tsx#L586-L604` 未向 `WritingView` 和 `TranslationView` 传入 `isExamMode`，且两组件分别在第 66 行和第 84 行硬编码 `allowWordLookup={true}`。

### 高杠杆修复方案
1. **考试模式倒计时与持久化**：在 `exam` 模式下提供标准四级倒计时（默认 125:00，可选单模块倒计时如阅读 40:00 / 写作 30:00），剩余 10 分钟变琥珀色提醒、00:00 弹窗提示交卷；将 `elapsedSec` 随草稿一并存入 `localStorage` 防止误刷新归零。
2. **防剧透护栏**：在 `exam`（及有未交卷作答的 `practice`）状态下点击「复盘态」时，弹出确认提示“尚未交卷，直接查看答案将结束本次模考？”，避免误触剧透。
3. **补齐模考边界**：向 `WritingView` / `TranslationView` 透传 `isExamMode` 并在考试模式下关闭 `allowWordLookup`；在听力考试模式下提供“严格考场音轨（锁定倍速 1.0x 与回拖）”开关。

---

## Issue #6 `[P1]` 首页 38 套历年真题缺乏年份/音频/进度筛选与“继续刷题”入口，且顶栏「刷题台」永远写死跳回 2026 示例模拟卷

- **Labels**：`P1-high` `ux` `navigation` `information-architecture`
- **涉及代码位置**：
  - `apps/cet4-studio/src/app/page.tsx#L41-L55`、`#L87-L103`、`#L261-L278`
  - `apps/cet4-studio/src/app/layout.tsx#L16-L17`
  - `apps/cet4-studio/src/components/layout/TopNav.tsx#L14-L33`

### 真实学生痛点
1. **38 套真题平铺找卷极慢**：卷库已有 2020–2025 共 37 套真题 + 1 套示例卷（其中 26 套有音频、12 套缺音频）。学生想“先刷 2024 年且带完整听力的未做真题”，必须在双列 19 行的超长页面里逐张卡片肉眼扫标签。
2. **顶栏「刷题台」反直觉跳错卷**：学生刚刷着 `2025 年 6 月第 1 套`，切去「错题与生词本」复习了两个词，再点顶栏「刷题台」想回到刚才那套卷——结果被传回了 `2026 四级原创示例模拟卷`！
3. **首页充斥开发者工程黑话**：真实备考学生打开首页第一眼看到的徽章和介绍居然是“动静分离 · 本地 SQLite 持久化”、“content/papers/”、“通过 Zod 与引用完整性校验”，却没有学生真正需要的「继续上次刷题」和「总刷题进度 / 平均估分趋势」。

### 根因分析
1. `app/page.tsx` 为纯服务端渲染的静态列表，没有任何客户端筛选状态与搜索框。
2. `app/layout.tsx#L16-L17` 写死了 `const defaultPaperId = papers[0]?.id ?? "sample-cet4"`；由于 `listPaperSummaries()` 按 `year desc` 排序，`2026` 年的 `sample-cet4` 永远排在第 0 位，`TopNav` 的「刷题台」按钮便永久锁死在示例卷上。

### 高杠杆修复方案
1. **首页增加轻量化客户端卷库筛选条**：支持按 **年份（全部 / 2025 / 2024 / 2023 / 2022 / 2021 / 2020 / 示例）**、**音频状态（仅看含音频）**、**作答进度（未开始 / 已做 / 有待改错）** 快速过滤 + 标题/标签搜索。
2. **动态记忆最近刷题卷**：在 `PracticeWorkspace` 进入时将当前 `paper.id` 写入 `localStorage`（如 `cet4:last-paper-id`），`TopNav` 优先读取该值（其次回退到最近一次 `attempts.paperId`、最后才是最新真题而非示例卷）；首页 Hero 区放置高优先级「继续上次刷题」CTA。
3. **产品文案去工程化**：将首页 Hero 改为备考导向（已刷套数、最近平均估分、待复习数），将底部“离线管线 / Zod 校验”指南收纳到右上角或页脚的「导入真题包」折叠说明中。

---

## Issue #7 `[P1]` 选词填空（Banked Cloze）“备选词库”未吸顶且强依赖 `<select>` 盲选；底部 55 题答题卡缺乏听力/阅读分区隔断

- **Labels**：`P1-high` `ux` `reading` `answer-sheet`
- **涉及代码位置**：
  - `apps/cet4-studio/src/components/practice/TokenReader.tsx#L265-L297`、`#L520-L542`
  - `apps/cet4-studio/src/components/practice/TokenizedText.tsx#L66-L90`
  - `apps/cet4-studio/src/components/practice/PracticeWorkspace.tsx#L614-L671`

### 真实学生痛点
1. **选词填空（26–35 题）上下反复滚屏**：在右侧做到第 31–35 题时，顶部的「备选词库（A–O）」已经完全滚出可视区，学生看不到还剩哪些未使用词汇及词性；点文章里的空格 `{{31}}` 只能滚动聚焦右侧卡片，之后还得再点开原生 `<select>` 从 15 个词里找字母（且已用词在下拉框里没有任何标识，容易重复误选同一词）。此外，复盘态/做题态想点选词库里的生词查词也点不动。
2. **底部 55 题答题卡像一条超长“药丸带”**：55 个纯数字按钮（1–55）横向排成一整行（`overflow-x-auto`），听力（1–25）与阅读（26–55）、选词/长篇/仔细阅读之间**没有任何视觉分隔或分组标签**，在笔记本 13 寸屏或移动端上需要不停横向拖动找题号，且完全看不到写作与翻译的完成状态。

### 根因分析
1. `TokenReader.tsx#L265` 注释写着 `Sticky Word Bank for Banked Cloze`，但第 267 行容器 `className` 漏加了 `sticky top-0 z-10`；第 286 行词库词条为纯 `<div>`，未支持点击回填当前聚焦空，也未接入 `<TokenizedText>`。
2. `PracticeWorkspace.tsx#L617-L648` 将 `allObjectiveQuestions` 扁平化后直接 `.map()` 渲染为单行按钮流，未按 `part` / `unit` 分组，且底部栏缺少“展开完整答题卡浮层”选项。

### 高杠杆修复方案
1. **重构选词填空高流畅交互**：
   - 给词库卡片补齐 `sticky top-0 z-10 backdrop-blur` 吸顶，使其随右侧题目滚动常驻可见；
   - 支持 **「点文章空格 / 右侧题号激活 → 直接点词库词条一键填入并自动跳下一空」**（再次点击已填词条可取消），`<select>` 下拉框作为辅助同时标注 `（已用于第 X 题）`；非考试/复盘模式下，词条旁提供小查词图标。
2. **升级底部答题卡信息架构**：
   - 在听力（1–25）与阅读（26–55）之间插入清晰的分组芯片（如 `听力` / `选词` / `长篇` / `仔细阅读`），末尾补充 `写` / `译` 两个状态徽标（已写字数 > 0 高亮）；
   - 提供「展开答题卡」弹出网格面板（方便窄屏/平板一眼看全 55 题作答与正误分布，并自动 `scrollIntoView` 当前题号）。

---

## Issue #8 `[P2]` 精读与错题复盘闭环断层：18 套真题写作/翻译复盘露出“Core 层/二期规划”工程文案、`AiExplainBox` 纯文本输出且不回显已缓存精讲、错题本缺少多维筛选

- **Labels**：`P2-medium` `ux` `review` `ai-explain`
- **涉及代码位置**：
  - `apps/cet4-studio/src/components/practice/WritingView.tsx#L114-L118`、`#L173-L178`
  - `apps/cet4-studio/src/components/practice/TranslationView.tsx#L89-L93`、`#L125-L130`
  - `apps/cet4-studio/src/components/practice/AiExplainBox.tsx#L21-L62`、`#L112-L116`
  - `apps/cet4-studio/src/components/review/ReviewClient.tsx#L31-L44`、`#L169-L171`、`#L236-L260`

### 真实学生痛点
1. **近半数真题（18/38 套，含 2025 最新真题）写作/翻译复盘“唱空城计”**：学生认真写完 150 词作文或一段汉译英，切入复盘态想对答案，结果右侧既无范文也无参考译文，反而冒出“当前试卷为 Core 层入库数据”“二期规划：将接入 SQLite `ai_cache` 缓存”等面向开发者的内部排期文案，瞬间出戏。
2. **`AiExplainBox` 精讲排版粗糙且切换即“失忆”**：大语言模型返回的精讲内容包含大量 Markdown 格式（`### 定位依据`、`**正确选项分析**`、`- 干扰项排除`），但组件直接用 `whitespace-pre-wrap` 纯文本渲染，满屏星号与井号极难扫读；同时，学生前一天花钱/花时间生成并已缓存在本地 SQLite 的 AI 精讲，第二天回到该题复盘时不会自动回显，每题都得重新点一次按钮。
3. **错题本随刷题量增长迅速失控**：刷完 10 套卷后错题本轻松突破 100+ 题，当前仅支持 `全部 / 待攻克 / 已改对` 三态过滤，**无法按试卷、按题型（听力 vs 阅读 / 选词 vs 仔细阅读）筛选，也无法一键发起“错题重做（遮盖答案重新作答）”**；此外，在 `/review` 页面已挂载状态下点击顶栏不同 `?tab=` 链接，由于 `ReviewClient.tsx#L32-L34` 仅首帧读取 `searchParams`，Tab 也不会联动切换。

### 高杠杆修复方案
1. **打通主观题 AI 按需范文/译文与批改**：在写作与翻译复盘区移除“Core 层 / 二期规划”等内部工程文案；当静态范文/参考译文缺失时，复用现有 `/api/ai/` 缓存架构提供「AI 生成参考范文与批改建议」按钮（未配置 API Key 时则给出结构化四级自查 Checklist：字数、三段式、关键词覆盖、时态拼写）。
2. **增强 `AiExplainBox` 阅读与缓存体验**：引入轻量 Markdown 渲染（支持标题、粗体、列表、引用块）；在进入复盘态加载某单元时，批量查询该单元已命中的 `ai_cache` 题号（或提供轻量的 `GET /api/ai/explain?paperId=...&unitId=...`），对已缓存题目默认展开或标注「已缓存精讲」。
3. **补齐错题本筛选与闭环重练**：
   - 在 `ReviewClient` 增加「按题型（听力 / 阅读）」「按试卷」下拉筛选及关键词搜索；
   - 增加 `useEffect` 同步 `searchParams.get("tab")`；
   - 为错题卡片增加「原地遮答案重选」或「一键重练待攻克错题」微模式，真正形成“错题 → 二刷做对 → 自动流转已改对”的提分闭环。
