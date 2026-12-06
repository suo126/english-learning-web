# 主审（Opus 5.5）问题修复清单 — PR #18

主审结论：**需修后再合**。下面只列本 PR 要动的，按顺序做，全部完成后压成 **一个** commit：`fix(ux): address review findings (#13-#16)`。

## 必须修（P1）

### R1（P1-1）#15 模式优先级：旧篇级键不能压过卷级键

现状 `src/lib/practice/modes.ts` `resolvePreferredMode`：

```
urlMode ?? unitMode ?? paperMode ?? defaultMode ?? "study"
```

复现：A 卷阅读篇选「解析」→ 切听力篇选「考试」→ 切回阅读篇，命中旧的 `cet4-mode:A:R1=analysis`，落回解析，违反验收「A 卷选考试 → 切到 A 卷阅读篇仍是考试」。

要求改成：

```
urlMode ?? paperMode ?? defaultMode ?? unitMode ?? "study"
```

并同步 `scripts/check-mode-priority.ts` 第二条断言（`unitMode: "wrong", paperMode: "exam"` → 期望 `"exam"`），注释改为「旧篇级键只在无卷级/全局记录时兜底」。

## 应该修（P2，低风险高收益）

### R2 #16 顶栏「刷题台」续练不带 part/unit/q
`src/components/layout/TopNav.tsx` 的刷题台链接仍是 `/practice/${recentPaperId}`。改为 `buildResumeHref(recentPaperId, readLastPracticePosition())`（`buildResumeHref` 已从 `@/lib/practice/last-position` 导出）。

### R3 #16 恢复滚动优先于定位
`src/components/home/PaperLibraryClient.tsx` 目前：有 target 就 `scrollIntoView`，否则才 `scrollTo(savedY)`。规范是「先恢复 scrollY，只有与目标卡冲突才以目标卡为准」。
改为：先 `window.scrollTo({ top: restoredScrollYRef.current })`（>0 时），随后读取目标卡 `getBoundingClientRect()`，只有当它不在视口内（`top < 0 || bottom > innerHeight`）才 `scrollIntoView({ block: "center" })`。

### R4 #14 「标记 0」点开是空抽屉
`PracticeWorkspace.tsx` 底部「标记 N」按钮在 `flaggedCount === 0` 时仍可点，打开后 `groupQuestions.length === 0` 全部 `return null`，得到空白抽屉。
要求：`flaggedCount === 0` 时按钮 `disabled`（保留视觉但降低不透明度）+ 抽屉内 `onlyFlagged && flaggedCount === 0` 时渲染空态文案「暂无标记题目 · 在题号旁点旗标即可标记」。

### R5 #14 F 快捷键作用域与连发
`PracticeWorkspace.tsx` 的 F 监听：加 `if (e.repeat) return;`，并把作用域限制在可作答态（`studyMode === "study" || studyMode === "exam" || studyMode === "wrong"`），`analysis` / `reading` 复盘态不响应。

### R6 #15 切篇时 wrong 回退不要反复 toast
`switchUnitOrPart` / `jumpToQuestion` 里的 `showToast("本篇暂无未解决错题，已切到精学")` 去掉（静默回退）；保留挂载/URL 决策时的提示（规范只要求「记住 wrong 且本卷无错题时提示」）。

### R7 #15 取消「跳过听力」后反复弹窗
用户取消后 `studyMode` 仍是 `study`，每次切篇/切题都会再弹。加一个 `examSkipDismissedRef`（本卷内存即可）：在跳过听力弹层的取消/关闭回调里置 `true`；`switchUnitOrPart`、`jumpToQuestion`、以及 URL 同步 effect 在 `examNeedsSkipConfirm` 分支先检查该 ref，已置位则静默 `setStudyMode("study")` 不再弹。用户重新显式点「考试模式」时清掉该 ref。

### R8 #13 交卷后考试模式顶部文案
`ListeningPlayer.tsx` 顶部提示在 `unitSubmitted` 后回落成「点击选答案 · 右键或点右侧划线图标可排除干扰项」。改为：`studyMode === "exam"` 时始终用考场口径（`isExamMode ? 考场文案 : studyMode === "exam" ? "模拟考场 · 交卷后复盘：题干与解析已恢复" : 精学文案`）。

## 明确不做（写进 PR 正文的「已知限制」）

- **P1-2 #16 首帧 12 张闪动**：`src/app/page.tsx` 是 `force-static`，服务端 HTML 固定渲染 12 张，`useLayoutEffect` 只能消除水合后的中间态，无法阻止水合前那次静态首屏绘制。issue #12 的非目标也写了「不动首页 force-static 结构：全部在客户端水合后恢复」。本 PR **不**改成内联脚本方案，PR 正文把该验收项从 `[x]` 改为 `[ ]`，写清原因与后续修法（首页 head 内联脚本读 `cet4-library-state`/`cet4-last-position`，渲染全量卡片 + CSS 默认隐藏第 12 张之后）。
- **`?mode=` 经「跳过听力」确认后污染全局默认**：暂不修，PR 正文记为已知限制（修法：记录模式来源，URL 来源只写篇级键）。
- 首帧先以 `study` 渲染再切 `exam`：暂不修，同上记为已知限制。

## 完成后

- `pnpm exec tsx scripts/check-mode-priority.ts`、`pnpm typecheck`、`pnpm build` 全绿；
- `git push`，确认 PR #18 的 CI 仍为 SUCCESS；
- 回报：新 commit 短 SHA、三条命令输出；
- PR 正文相应更新：R1–R8 修复说明、验收清单勾选改动（#16 首帧那条改成未勾选）、已知限制小节。
