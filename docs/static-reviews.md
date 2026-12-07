# 静态精析（`content/reviews/`）离线生产流程

每套卷一个文件 `content/reviews/<paperId>.json`，schema 见 `src/lib/papers/reviews.ts`，
并以该卷的 `contentHash`（`src/lib/papers/hash.ts`）钉死；卷面教学内容一变，旧精析自动失效。

已覆盖：`sample-cet4`、`cet4-2025-12-1`、`cet4-2025-12-2`、`cet4-2025-06-1`、`cet4-2025-06-2`、
`cet4-2025-06-3`、`cet4-2024-12-1`、`cet4-2024-12-2`、`cet4-2024-12-3`。
其余卷仍显示「本卷暂无精析」，用 `scripts/survey-reviews.ts` 看剩余清单。

## 流程

1. **盘点缺哪些卷**

   ```bash
   pnpm exec tsx scripts/survey-reviews.ts
   ```

   输出每套卷的客观题数、`contentHash` 与精析状态（`ok` / `missing` / `stale`）。

2. **抽取喂给模型的输入**（含原文、题干、选项、标答、定位句 id）

   ```bash
   pnpm exec tsx scripts/extract-review-input.ts cet4-2025-06-1 listening
   pnpm exec tsx scripts/extract-review-input.ts cet4-2025-06-1 reading
   ```

   产物：`work/review-input/<paperId>.<part>.txt`，文件开头自带输出规范（只出 `questions`，
   `source: "upstream"`，`reviewedAt` 为生成当天，四选项题必须给 A–D `optionNotes`，选词填空 /
   段落匹配不给）。规范第 5 条要求以卷面 `correctAnswer` 为准——实测模型会自行改答案，所以提示词里
   也要再强调一次「标答不可更改，summary 的『对应选项 X』必须是标答字母」。

3. **喂给 Gemini 网页会话**

   - 一次一个 part（听力 25 题 / 阅读 30 题），把 `.txt` 用「上传文件」作为附件发出，正文一两句即可。
   - 模式：`Neon（高）` 是首选，但 2026-12 实测该模式在 `suobai66@gmail.com` 账号里会整段拒答
     （连「回我一句收到」都回「我只是一个语言模型…」），此时对话切 `Hydrogen（高）` 可正常输出。
   - 一条会话只跑 1 part 更稳：长会话里 Neon 会拒答，Hydrogen 也会变慢。用完的临时会话要删掉。

4. **取回模型输出**

   - 会话菜单 →「导出到 Google 文档」→ `gog docs export <docId> --format txt --out work/review-raw/_doc_<id>.txt`
     （导出的是纯文本，字符不会被折行破坏；比复制粘贴稳定）。
   - 导出完就把那份临时文档移入回收站：`gog drive delete <docId> --force`。
   - 模型输出的 JSON 偶尔带 `\'`、未转义的内层引号，用
     `python3 work/tools/pull_review.py <exported.txt> <paperId> <part>` 抽取（宽容解析器，
     按该卷应有的 qid 匹配 Response 段落），产物写 `work/review-raw/<paperId>.<part>.json`。

5. **落地并校验**

   ```bash
   pnpm exec tsx scripts/build-review.ts cet4-2025-06-1          # 只校验
   pnpm exec tsx scripts/build-review.ts cet4-2025-06-1 --write   # 校验通过后写入 content/reviews/
   ```

   校验项：JSON 可解析、schema（Zod）、qid 与卷面完全一致、`optionNotes` 键合法且四选项题齐全、
   `contentHash` 与卷面一致、`summary` 中「选项 X」与标答一致、`reviewedAt` = 当天。

6. **抽查英文引文是否忠实命中原文**

   ```bash
   python3 work/tools/check-quotes.py cet4-2025-06-1 cet4-2025-06-2
   ```

   选词填空的 `...` 省略、以及引文里再套引号的情况会被报成 miss，逐条看一眼即可，不是错引。

7. **仓库级校验 / 构建**

   ```bash
   pnpm validate:papers     # 注意：本地缺 audio.mp3 的卷会先报音频缺失（既有环境问题，与精析无关）
   pnpm typecheck && pnpm build
   ```
