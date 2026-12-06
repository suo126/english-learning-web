# 静态精析（`content/reviews/`）离线生产流程

每套卷一个文件 `content/reviews/<paperId>.json`，schema 见 `src/lib/papers/reviews.ts`，
并以该卷的 `contentHash`（`src/lib/papers/hash.ts`）钉死；卷面教学内容一变，旧精析自动失效。

已覆盖：`sample-cet4`、`cet4-2025-12-1`、`cet4-2025-12-2`（各 55 题）。
其余 35 套仍显示「本卷暂无精析」。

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
   `source: "upstream"`，`reviewedAt`，四选项题必须给 A–D `optionNotes`，选词填空 / 段落匹配不给）。

3. **喂给固定 Gemini 会话**（`https://gemini.google.com/app/1017f52d219147fd`，不要新开会话）

   - 用「上传文件」把上一步的 `.txt` 作为附件发出，正文只写一两句指令。
   - 实测：深度模式（Neon）在该超长会话里会返回「请恕我爱莫能助…」类拒答，改用「日常帮助
     Hydrogen」模式可正常输出。
   - 一次只喂一个 part（听力 25 题 / 阅读 30 题），输出约 1.5 万字符。

4. **落地并校验**

   把模型输出的 JSON 存成 `work/review-raw/<paperId>.<part>.json`（一个 part 可拆成
   `.part1.json` / `.part2.json` 多个文件，会按文件名排序合并）。

   ```bash
   pnpm exec tsx scripts/build-review.ts cet4-2025-06-1          # 只校验
   pnpm exec tsx scripts/build-review.ts cet4-2025-06-1 --write   # 校验通过后写入 content/reviews/
   ```

   校验项：JSON 可解析、schema（Zod）、qid 与卷面完全一致、`optionNotes` 键合法且四选项题齐全、
   `contentHash` 与卷面一致、`summary` 中「选项 X」与标答一致。

5. **仓库级校验 / 构建**

   ```bash
   pnpm validate:papers     # 注意：本地缺 audio.mp3 的卷会先报音频缺失（既有环境问题，与精析无关）
   pnpm typecheck && pnpm build
   ```
