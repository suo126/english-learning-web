# 补充说明：PR #17 合并后的事实（2026-12-06）

基线：`main @ 081b035`（Merge PR #17）。下列行号基于该 SHA；改动前请先 `grep -n` 定位，不要信任行号。

1. **草稿键已改为用户维度**
   `src/components/practice/PracticeWorkspace.tsx` L353-362：
   `storageKey = userId ? (contentHash ? \`cet4-draft:${userId}:${paperId}:${contentHash}\` : \`cet4-draft:${userId}:${paperId}\`) : null`
   ——`userId` 缺失时 `storageKey` 为 `null`（不落盘）；旧键 `cet4-draft:${paperId}:${contentHash}` 在 hydrate 时迁移（L564-610）。
2. **草稿字段**（`latestDraftRef`，L363-372）：`answers / eliminated / readingHighlights / writingText / translationText / elapsedSec`；`saveDraftNow`（L378-395）保存时追加 `listeningTimes`。
   → #14 的 `flaggedQuestionIds` 必须：加入 `latestDraftRef`、hydrate 时读取（缺省 `[]`）、`saveDraftNow` 写入，并与旧键迁移逻辑共处（旧数据无该字段时补 `[]`）。
3. **模式读取**：`readUnitModeFromStorage`（L422-441，键 `cet4-mode:${paperId}:${unitId}`，读不到直接 `study`）；URL 同步 effect（L443-505，`initialSelection.urlMode` 优先）；`applyModeChange`（L1007）；L1089 与 L1599 两处会强制写模式；`getUnitModeStorageKey` 在 `src/lib/practice/modes.ts`。
4. **`cet4-last-paper`** 写入在 L508-514；`TopNav.tsx` 与卷库 banner 读取它。
5. **卷库**：`src/components/library/PaperLibraryClient.tsx`（`INITIAL_VISIBLE_COUNT = 12`、`query/selectedYear/selectedType/showAll` 均为 `useState`、卡片 `<article>` 无 id）——按 grep 定位。
6. **无 Playwright / jest**：#11 的“单元测试”用 `scripts/` 下的 tsx 断言脚本（参考 `scripts/check-auth-merge.ts`，用 `pnpm exec tsx scripts/xxx.ts` 跑）；#09 要求的 e2e 断言在仓库内无法落地，改为本地手工/DOM 证据 + PR 里注明“未在真实浏览器交互测试”。
7. **验证命令**：`pnpm typecheck`、`pnpm build`（`prebuild` 会跑 `tsx scripts/build-content.ts`）。CI 只跑 typecheck + build。
8. **允许改动范围**：`src/**`、`scripts/**`（新增断言脚本）。不得改 `src/generated/**`、`content/**`、数据库 schema、`/api/attempts` 判分与错题逻辑；不得新增依赖（保持零新增外部依赖）。
9. **提交**：4 个独立 commit（#13、#14、#15、#16 各一个，消息用 `fix(#13): ...` 形式），分支 `feat/ux-demo-polish-13-16` 从最新 `main` 切出；PR 正文含 `Closes #13`…`Closes #16` 与“未验证边界”小节。
