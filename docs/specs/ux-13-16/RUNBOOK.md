# RUNBOOK：一次修完 Issues #13–#16（#13 → #14 → #15 → #16）

执行者：Codex（DeepSeek-V4.1-Flash）。审查：Claude Opus 5.5。基线：`main @ 081b035`（PR #17 已合并）。

## 0. 准备

```bash
git fetch origin main spec/ux-13-16
mkdir -p /tmp/ux-spec
for f in 09-exam-listening-stem.md 10-question-flag.md 11-mode-preference-memory.md 12-library-position-restore.md ux-round3-verdict.md ADDENDUM-post-pr17.md; do
  git show origin/spec/ux-13-16:docs/specs/ux-13-16/$f > /tmp/ux-spec/$f
done
git checkout -b feat/ux-demo-polish-13-16 origin/main
pnpm install --frozen-lockfile
```

必读：`/tmp/ux-spec/` 下 6 份文件。每份 issue 文档的「验收标准」就是完成标准。
与 issue 文档冲突时，以 `ADDENDUM-post-pr17.md`（PR #17 合并后的事实：草稿键已改为用户维度等）为准。

## 1. 四个 commit（每个 issue 一个，逐个 typecheck 通过后再提交）

1. `fix(#13): hide listening stem in exam mode` — 见 `09-exam-listening-stem.md`
2. `feat(#14): question flags in draft, card button, answer-sheet filter` — 见 `10-question-flag.md`
3. `feat(#15): four-layer mode preference memory with explicit fallback` — 见 `11-mode-preference-memory.md`
4. `feat(#16): restore library filters, scroll and last position` — 见 `12-library-position-restore.md`

## 2. 硬约束

- 只改 `src/**`、`scripts/**`（新增断言脚本）。不改 `src/generated/**`、`content/**`、数据库 schema、`/api/attempts` 判分与错题逻辑。
- 不新增依赖（零 external dependency）。
- 每个 commit 各自 `pnpm typecheck` 通过。
- 不 push `main`，不 merge PR。

## 3. 验证（结果全部贴回）

```bash
pnpm exec tsx scripts/check-mode-priority.ts   # #15 新增，四层 fallback + 两种不可用回退
pnpm typecheck
pnpm build
```

## 4. 推送与 PR

```bash
git push -u origin feat/ux-demo-polish-13-16
gh pr create --base main --head feat/ux-demo-polish-13-16 \
  --title "feat(ux): exam stem hiding, question flags, mode memory, library position (#13-#16)" \
  --body-file /tmp/pr-body.md
```

`/tmp/pr-body.md` 必须包含：

- 变更摘要（4 段，各带文件清单）
- `Closes #13` / `Closes #14` / `Closes #15` / `Closes #16`
- 四个 issue 的验收清单逐条勾选（勾不上的写清原因）
- typecheck / build / 断言脚本的实际输出
- 「未验证边界」：仓库无 Playwright / jest，未做真实浏览器端到端交互测试；列出哪些交互仅由代码审查覆盖

## 5. 回报

分支名、4 个 commit 短 SHA、PR 链接、三条验证命令结果。
