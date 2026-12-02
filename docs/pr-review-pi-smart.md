# Round 1 QA PR 代码审查报告

- 审查范围：commit `ffb376d`、`20e851a`（分支 `t3/reverse-english-learning-site`）
- 审查对象：`apps/cet4-studio/src/` 下 PracticeWorkspace.tsx、TokenReader.tsx、TokenizedText.tsx、WordPopover.tsx、ListeningPlayer.tsx、PaperLibraryClient.tsx、ReviewClient.tsx、TopNav.tsx、api/attempts、api/ai/explain、api/review/wrong
- 审查方式：基于实际读取到的源码逐处核查，**未做本地运行时验证**；部分未读到的代码区间（见文末“未覆盖范围”）不纳入结论

## 结论先行

未发现会直接导致崩溃/数据损坏/安全漏洞的 **P0** 问题，可以合并；但存在 **3 项 P1**（建议合并前修复或至少建 issue 跟踪）和若干 **P2** 细节，详见下文。

---

## P1（建议修复后再合并，或合并后短期内跟进）

### P1-1 AI 讲解缓存 key 未纳入学生作答，存在“串答案”风险
**文件**：`apps/cet4-studio/src/app/api/ai/explain/route.ts`
- GET 处理函数按 `` `explain:${paperId}:${questionId}` `` 读缓存（约 L17 附近）
- POST 处理函数按完全相同的 key 写缓存（约 L86-88），但生成内容时把 `userAnswer`（学生选择）拼进了 LLM 的 prompt（L104：`userAnswer ? \`学生选择：${userAnswer}\` : ""`）

**问题**：同一道题，如果第一次有人用错误答案 A 触发了讲解生成并写入缓存，缓存文本里会包含“你选择了 A，错在…”这类针对 A 的解释。之后任何人（或同一用户换了答案 B 之后）再次请求该题讲解，只要没有 `forceRefresh`，拿到的仍是针对 A 的旧缓存文本——讲解内容与当前学生的真实作答不符，属于**数据一致性 bug**，而不仅是体验问题。

**建议**：把 `userAnswer`（或其哈希）纳入 `cacheKey`，或者把讲解内容设计为与具体错误选项无关（只讲标准答案依据 + 全部干扰项排除原因），避免缓存污染。

### P1-2 `/api/attempts` 不校验 `scope` 合法性就持久化成绩
**文件**：`apps/cet4-studio/src/app/api/attempts/route.ts`
- `SubmitAttemptSchema` 里 `scope: z.string().default("full")`（L14）仅约束类型，不校验取值
- L66 直接 `gradeObjectiveSubmission(paper, answers, scope)`，随后 L71-80 无条件 `db.insert(attempts)`

**问题**：客户端传来的 `scope` 理论上应该是 `"full"` 或某个真实存在的 unit id（对应 `PracticeWorkspace.tsx` 里 `activeObjectiveUnit.id`），但服务端从未验证这个 id 在当前 `paper` 里是否真实存在。一旦前端出现竞态/旧闭包（比如用户在提交请求发出后又切换了试卷/单元）传来一个不属于该 paper 的 scope，后端既不报错也不拒绝，会静默生成一条可能题数为 0、却仍计入历史记录的“脏”成绩，污染 `attempts` 表和错题本同步逻辑。

**建议**：服务端二次校验 `scope === "full" || paper 中存在该 id 对应的 unit`，不满足则 400。

### P1-3 `syncUrlLocation` 用 `history.replaceState` 绕开 Next.js 路由，浏览器前进/后退语义被破坏
**文件**：`apps/cet4-studio/src/components/practice/PracticeWorkspace.tsx`
- `syncUrlLocation`（约 L272-289）直接操作 `window.history.replaceState`，不经过 `router.replace`
- 对应的“根据 URL 变化回灌状态”的 `useEffect`（约 L220-227）依赖 `searchParamsKey`（即 `useSearchParams().toString()`）

**问题**：这个设计确实规避了“修改 URL → 触发 useSearchParams 变化 → 又触发状态同步 effect → 又调 syncUrlLocation”的无限循环（因为 `replaceState` 不会让 Next 的 `useSearchParams()` 感知到变化），这点是对的、是刻意为之。但副作用是：用户在同一张试卷内切换 Part/Unit/Mode 的每一步都**不会**写入浏览器历史栈。用户做题中途切换了好几次 Part 再按“后退”，会直接跳出 `/practice/[paperId]` 页面，而不是回到上一个 Part/Unit——这与典型的“后退=撤销上一步”用户直觉不符，属于可感知的功能回归点，建议至少在 QA 文档里明确标注为已知行为，而不是静默存在。

---

## P2（体验/代码整洁度，不阻塞合并）

1. **共享连续音轨下，“本节时长”实际是整份音频总长**
   `ListeningPlayer.tsx` L198-205：当 `isSharedContinuousTrack` 为真时 `sliceEndSec = null`，`effectiveEndSec` 退化为 `totalDurationSec`（即整份共享音频的总时长），导致该 unit 的进度条、`nudgeSec`、A-B 复读等全部基于“整轴”而非“这一小节”。这是因为数据里没有给出该场景下每个 unit 的起止时间，技术上无解，建议在 UI 上提示“本段音频为连续全卷音轨，进度条显示整卷进度”，避免用户误解。

2. **跨主 Tab 切换会打断听力连续播放**
   `PracticeWorkspace.tsx` 中 `{activePart === "listening" && activeListeningUnit && <ListeningPlayer .../>}` 是条件渲染，切到“阅读/写作/翻译”会把 `ListeningPlayer` 整体卸载，底层 `<audio>` 随 DOM 销毁，播放状态/进度全部丢失。本次修复确认了“同一听力 Tab 内切换 unit 时音频不中断”，但“连续播放”仅在听力 Tab 内部成立，跨主 Tab 切换仍会打断，如果这不是预期行为需要额外用一个挂在更上层、常驻的 audio 实例来承载。

3. **选词填空（Banked Cloze）两套“当前空”状态可能短暂不同步**
   `TokenReader.tsx` 内部自管 `quickPickQuestionId`（原文内嵌浮层选词器），而右侧“备选词库”面板走的是父组件 `focusedQuestionId`（`activeBankTargetQuestion`，约 L159-168）。点击词库条目填词后仅通过 `onFocusQuestion` 推进父组件的 `focusedQuestionId`（约 L374-382），不会联动关闭/推进 `quickPickQuestionId`。两套高亮/激活判定（`TokenizedText.tsx` 里 `isActive: focusedQuestionId === q.id || quickPickQuestionId === q.id`）在交替使用“点原文空格”和“点词库条目”两种操作方式时，理论上会出现两个空同时呈“激活态”样式的短暂不一致，建议统一成单一状态源。

4. **错题 PATCH 对不存在 id 静默成功**
   `api/review/wrong/route.ts` 的 `PATCH`：若 `id` 不匹配任何记录，`update` 影响 0 行后仍返回 200 且 `item: null`，前端 `handleSaveWrongNote`/`handleToggleWrongStatus` 只在 `json.item` 为真时更新 UI——用户点“保存备注”后没有任何报错提示，也没有“已保存”的视觉反馈，容易被误以为卡住，建议 404。

5. **草稿 hydration effect 的重跑风险**
   `PracticeWorkspace.tsx` L249-301 的 hydration effect 依赖 `[storageKey, latestAttempt]`。若上层因为非预期原因重渲染导致 `latestAttempt` 这个 prop 引用发生变化（目前它来自服务端组件 props，正常情况下稳定），该 effect 会重跑并用 localStorage/历史 attempt 覆盖当前会话里尚未来得及写回 localStorage 的最新作答。当前触发条件较少见，不建议现在改，留个关注点即可。

---

## 未覆盖范围（本次未完整审阅，不纳入以上结论）

- `TokenReader.tsx` 约 L430-820：Banked Cloze 内嵌浮层选词器（quick-picker）的具体 JSX/定位/键盘导航实现未完整读取，仅审查了其状态管理部分（`quickPickQuestionId` 相关 handler）。
- `lib/scoring/cet4.ts`（`gradeObjectiveSubmission`/`ScoreReport` 内部实现）、`app/practice/[paperId]/page.tsx` 未读取到，无法确认 `scope` 在评分函数内部的兜底行为是否已经隐式处理了 P1-2 里提到的非法 scope 场景——如果评分函数内部已对非法 scope 做了防御（比如非法则按 0 题处理并被上层拒绝持久化），P1-2 的实际风险等级可以下调，建议复核该函数后再定最终优先级。
- `WritingView.tsx` / `TranslationView.tsx` / `AiExplainBox.tsx` 未读取，移动端响应式细节未逐一验证（仅看了 `WordPopover.tsx` 的 `max-sm:` 响应式覆盖和 `TopNav.tsx` 的 `shortLabel` 处理，均正常）。

## 总体评价

本轮修复覆盖面广、注释详尽，关键的“URL 同步避免死循环”“共享音轨保活”等易错点处理思路是对的。建议合并前至少确认一下 P1-1（AI 讲解缓存 key）和 P1-2（scope 校验），这两处是会实际影响数据正确性的问题；P1-3 和全部 P2 可以记录为后续 ticket。
