# Gemini 裁决记录：4 个 UX 问题 + Demo/解析闭环（2026-12-06）

对话窗口：https://gemini.google.com/app/7a686b06827458c9（架构方案对抗审查，第 3 轮）
输入：`work/cet4-standalone/gemini-ux-round3.txt`（附 P1–P5 源码事实）
模型输出要点（原文摘录 + 归纳）：

## P1 听力考试模式拟真度

- 裁决：考试模式下**隐藏题干 `q.prompt`**（只保留选项），替换为题号/占位提示（「第 N 题 · 听音作答」）；**允许排除干扰项按钮**；阅读题（`TokenReader.tsx`）**保留题干**，因纸质试卷本身印有题干。
- 矩阵：考试模式 → 听力题干隐藏、听力选项/作答/划除保留、阅读题干保留、阅读选项保留；非考试模式（精学/练习等）全部保留。

## P2 标记不确定题

- 裁决：状态存进**草稿 JSON**（`latestDraftRef` 同步持久化），不进 `attempt` 行、不参与判分；题卡给独立「标记」切换按钮；答题卡抽屉增加「已标记」状态统计与「只看标记 N 题」跳转列表；与排除项**正交独立**（互不覆盖、互不互斥）。
- 细节：draft 新增 `flaggedQuestionIds: string[]`；题号旁轻量标记按钮（考试模式可用）；答题卡新增「标记」胶囊样式 + 顶部筛选开关；可同时标记并排除某选项。

## P3 模式记忆

- 裁决：优先级 `?mode=` > 卷级偏好 `cet4-paper-mode:${paperId}` > 全局默认 `cet4-default-mode` > `study`；不可用时显式提示并按规则回退，不静默吞掉；记住 `exam` 模式**不自动开始播放**，仍须用户点「开始考试播放」。
- 回退：exam 但无音频 → 跳过听力确认弹层；wrong 但无未解决错题 → 提示后回退 study。

## P4 首页返回丢失位置

- 裁决：筛选条件、`showAll`、`scrollY` 以及 `lastPosition`（paperId/part/unitId/questionId）均存 localStorage；练习页增加显式「返回卷库」按钮，TopNav 首页点击也走同一恢复逻辑；卷库首帧先按 `lastPosition` 自动展开（showAll 或包含目标卷），挂载后恢复 `scrollY` 并给目标卷卡加锚点与高亮 ring。
- 键：`cet4-library-state`（filters/showAll/scrollY）、`cet4-last-position`（`{paperId, part, unitId, questionId}`）；续练跳转带 part/unitId/questionId。

## P5 评测 Demo + 离线批量解析

- 裁决：先用现有解析 + 兜底提示跑通可评测 Demo 并完成一轮集中评测修复，再批量离线生成 `content/reviews/<paperId>.json` 接入构建与 `AnswerReviewPanel`。
- 执行顺序：**P1–P4 → 评测闭环与修 Bug → 批量生成 reviews + 接入构建 → PR-E**。
- 单条 review 必填：`summary`、`steps`（非空数组）、`optionNotes`、`source`、`reviewedAt`（外层 `paperId`、`contentHash`、`questions[qid]`）。
- 单卷 batch prompt：打包该卷所有客观题的 qid/题干/选项/标准答案/定位句或听力原文上下文，要求严格输出对应 paperId + contentHash 的 JSON（只覆盖该卷）。
- 校验合流：断言 qid 存在、必填齐全、contentHash 匹配（不匹配则警告且运行时忽略该条）；纳入 `outputFileTracingIncludes` 与 `reviews.ts` 加载链路。
- 无解析时：`AnswerReviewPanel` 收到 `review === null` 展示标准答案 + 定位句/上下文 + 明确提示「本题解析尚未录入」，不发线上 AI 请求。
- 体量：P1–P4 约 4 个独立小 PR；Demo 评测与修 Bug 中；批量 reviews 中偏大（约 1,735 道待补）。
