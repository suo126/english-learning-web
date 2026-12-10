# 阅读离线译文 Sidecar（`content/translations/`）与生产流程

每套卷的离线译文以独立 sidecar 文件保存在 `content/translations/<paperId>.json`，schema 定义见 [`src/lib/papers/translations.ts`](../src/lib/papers/translations.ts)，并通过 `paper.json` 的 `contentHash`（[`src/lib/papers/hash.ts`](../src/lib/papers/hash.ts)）做整卷过期校验。

> **架构红线**：绝不修改 `content/papers/<id>/paper.json` 与 `src/lib/papers/hash.ts` 的 `contentHash` 计算逻辑，避免破坏现有 33 套静态精析（`content/reviews/`）与用户本地草稿。

## 1. 数据结构与按需 API

### Sidecar 文件格式（`content/translations/<paperId>.json`）

```jsonc
{
  "schemaVersion": 1,
  "paperId": "cet4-2025-12-1",
  "contentHash": "35efb9c5c26802d0",
  "updatedAt": "2026-12-07",
  "reading": {
    "sentences": {
      "r-a-p1-s1": "人们往往希望拥有尽可能多的选择。",
      "r-a-p1-s2": "他们认为这能最大化自己做出最佳决定的【26】。"
    },
    "questions": {
      "q36": { "promptZh": "……" },
      "q46": {
        "promptZh": "……",
        "options": { "A": "……", "B": "……", "C": "……", "D": "……" }
      }
    },
    "wordBank": {
      "r-sec-a": {
        "A": "adv. 大约；近似地"
      }
    }
  }
  // 可选预留：listening?: { sentences?: Record<string, string>, questions?: ... }
}
```

### 运行时读取与缓存策略

- 存储抽象（[`src/lib/content/store.ts`](../src/lib/content/store.ts) + [`src/lib/papers/translation-store.ts`](../src/lib/papers/translation-store.ts)）：
  - Cloudflare Workers：从私有 R2 桶 `CONTENT` 读取 `translations/<paperId>.json`（由 `scripts/upload-content.mjs` 同步上传）。
  - 本地运行 / 脚本：读取磁盘 `content/translations/<paperId>.json`。
- 按需 API（`GET /api/translations/[paperId]`）：
  - 优先从构建期 `getManifestEntryById(paperId)` 读取 `contentHash` 和 `published`（不存在或未发布返回 `404`），不额外读取 `paper.json`。
  - `status: "ok"`：返回 `200` 与 `reading` / `listening`；带匹配 `?v=<contentHash>` 时返回 `Cache-Control: public, max-age=31536000, immutable`，否则 `public, max-age=300`。
  - `status: "missing"`：返回 `200`（`reading: null, listening: null`），`Cache-Control: no-store`。
  - `stale` / `invalid`：统一返回 `200`（`status: "stale", reading: null, listening: null`），`Cache-Control: no-store`。
  - 绝不调用任何外部翻译 API。

---

## 2. 全库只读盘点结论（38 套卷）

运行盘点脚本：

```bash
pnpm survey:translations
```

关键发现：
- **卷数与题量**：共 **38** 套卷、**152** 个阅读单元（每卷 4 个单元：`banked_cloze` / `long_reading` / 2×`careful_reading`），合计 **3,842** 句阅读正文、**755** 条阅读题干（`long_reading` + `careful_reading`）、**1,520** 条选项、**570** 个选词填空词库词条。
- **`paper.json` 内嵌译文现状**：仅 `sample-cet4` 内嵌了完整阅读译文（37 句、15 题干、40 选项、15 词库词）；其余 **37 套真题的 `paper.json` 覆盖数均为 0**。
- **异常句检测（单句词数 > 80 或含换行）**：**0 条异常**（全库 3,842 句均已干净切句，无未切开的大段脏数据或异常换行）。
- **Sidecar 当前状态**：全库 38 套（37 套真题 + `sample-cet4`）均已生成 `content/translations/<paperId>.json`，`build-translation` 逐套 0 ERROR。

<details>
<summary>38 套卷逐卷盘点明细（`pnpm survey:translations` 实测输出）</summary>

| paperId | contentHash | units | sents(zh) | prompts(zh) | opts(zh) | bank(zh) | anomalies | sidecar |
| --- | --- | ---: | --- | --- | --- | --- | ---: | --- |
| `cet4-2020-07-1` | `4cb10555496a440a` | 4 | 107(0) | 20(0) | 40(0) | 15(0) | 0 | missing |
| `cet4-2020-09-1` | `48d8e9763fd5d52f` | 4 | 98(0) | 20(0) | 40(0) | 15(0) | 0 | missing |
| `cet4-2020-09-2` | `953ca0f22ef925b9` | 4 | 108(0) | 20(0) | 40(0) | 15(0) | 0 | missing |
| `cet4-2020-12-1` | `e0eac6182e520c86` | 4 | 95(0) | 20(0) | 40(0) | 15(0) | 0 | missing |
| `cet4-2020-12-2` | `50d98bc6e31e0367` | 4 | 115(0) | 20(0) | 40(0) | 15(0) | 0 | missing |
| `cet4-2020-12-3` | `1a2de93e66b4f908` | 4 | 113(0) | 20(0) | 40(0) | 15(0) | 0 | missing |
| `cet4-2021-06-1` | `0b1cd824b859b54f` | 4 | 92(0) | 20(0) | 40(0) | 15(0) | 0 | missing |
| `cet4-2021-06-2` | `6521ed7194114842` | 4 | 114(0) | 20(0) | 40(0) | 15(0) | 0 | missing |
| `cet4-2021-06-3` | `3e1e7b7c02aa1b00` | 4 | 113(0) | 20(0) | 40(0) | 15(0) | 0 | missing |
| `cet4-2021-12-1` | `ea6772c04b7ecc05` | 4 | 114(0) | 20(0) | 40(0) | 15(0) | 0 | missing |
| `cet4-2021-12-2` | `0413dcd5a69f425d` | 4 | 104(0) | 20(0) | 40(0) | 15(0) | 0 | missing |
| `cet4-2021-12-3` | `70b6e3d259c10f45` | 4 | 102(0) | 20(0) | 40(0) | 15(0) | 0 | missing |
| `cet4-2022-06-1` | `61963ac8714d03de` | 4 | 105(0) | 20(0) | 40(0) | 15(0) | 0 | missing |
| `cet4-2022-06-2` | `7bb6d47a46228ee4` | 4 | 105(0) | 20(0) | 40(0) | 15(0) | 0 | missing |
| `cet4-2022-09-1` | `9655cad193675055` | 4 | 92(0) | 20(0) | 40(0) | 15(0) | 0 | missing |
| `cet4-2022-12-1` | `fb4fbb3adcf85880` | 4 | 93(0) | 20(0) | 40(0) | 15(0) | 0 | missing |
| `cet4-2022-12-2` | `4fa4b1b75e9bd755` | 4 | 116(0) | 20(0) | 40(0) | 15(0) | 0 | missing |
| `cet4-2022-12-3` | `28fd2f174854fa88` | 4 | 116(0) | 20(0) | 40(0) | 15(0) | 0 | missing |
| `cet4-2023-03-1` | `c59e4740d62f96fb` | 4 | 105(0) | 20(0) | 40(0) | 15(0) | 0 | missing |
| `cet4-2023-06-1` | `1b9a8933ace4c395` | 4 | 111(0) | 20(0) | 40(0) | 15(0) | 0 | missing |
| `cet4-2023-06-2` | `bfd53e08aeeff129` | 4 | 97(0) | 20(0) | 40(0) | 15(0) | 0 | missing |
| `cet4-2023-06-3` | `8b03b1fdde0d2cde` | 4 | 105(0) | 20(0) | 40(0) | 15(0) | 0 | missing |
| `cet4-2023-12-1` | `c9b37a23e8c84ce2` | 4 | 88(0) | 20(0) | 40(0) | 15(0) | 0 | missing |
| `cet4-2023-12-2` | `9a79d790ba713ddf` | 4 | 80(0) | 20(0) | 40(0) | 15(0) | 0 | missing |
| `cet4-2023-12-3` | `71624f94de38a26c` | 4 | 109(0) | 20(0) | 40(0) | 15(0) | 0 | missing |
| `cet4-2024-06-1` | `7b3e1854eb3af8b5` | 4 | 106(0) | 20(0) | 40(0) | 15(0) | 0 | missing |
| `cet4-2024-06-2` | `c9579a15155fd0ff` | 4 | 104(0) | 20(0) | 40(0) | 15(0) | 0 | missing |
| `cet4-2024-06-3` | `fea394a7e6eba1d2` | 4 | 96(0) | 20(0) | 40(0) | 15(0) | 0 | missing |
| `cet4-2024-12-1` | `39d8b1d6dbde2812` | 4 | 103(0) | 20(0) | 40(0) | 15(0) | 0 | missing |
| `cet4-2024-12-2` | `babea132327c5e08` | 4 | 102(0) | 20(0) | 40(0) | 15(0) | 0 | missing |
| `cet4-2024-12-3` | `5778448cd0cb6335` | 4 | 102(0) | 20(0) | 40(0) | 15(0) | 0 | missing |
| `cet4-2025-06-1` | `f3cd0b2fe47b7096` | 4 | 98(0) | 20(0) | 40(0) | 15(0) | 0 | missing |
| `cet4-2025-06-2` | `c3074643988db4e8` | 4 | 94(0) | 20(0) | 40(0) | 15(0) | 0 | missing |
| `cet4-2025-06-3` | `cab3e6308f9b7d8b` | 4 | 86(0) | 20(0) | 40(0) | 15(0) | 0 | missing |
| `cet4-2025-12-1` | `35efb9c5c26802d0` | 4 | 102(0) | 20(0) | 40(0) | 15(0) | 0 | missing |
| `cet4-2025-12-2` | `bcaca9c1cda72e6e` | 4 | 110(0) | 20(0) | 40(0) | 15(0) | 0 | missing |
| `cet4-2025-12-3` | `ef7d0a13227c80c6` | 4 | 105(0) | 20(0) | 40(0) | 15(0) | 0 | missing |
| `sample-cet4` | `779f3d6ab137366e` | 4 | 37(37) | 15(15) | 40(40) | 15(15) | 0 | missing |

</details>

---

## 3. 离线生产与返修流程

### Step 1: 抽取按单元拆分的提示词输入

```bash
pnpm exec tsx scripts/extract-translation-input.ts cet4-2025-12-1
```

默认输出到 `work/translation-input/<paperId>.<unitId>.txt`（`work/` 已列入 `.gitignore`）：
- `banked_cloze`：附 `wordBank` 与仅供参考理解语境的答案映射，严格指令要求译文空位保留 `【26】` 等占位符且不得泄露答案词，并产出 `wordBank` 的简洁「词性. 中文释义」。
- `long_reading`：输出 `sentences` 与 `questions`（仅 `promptZh`）。
- `careful_reading`：输出 `sentences` 与 `questions`（`promptZh` + A–D `options`）。

### Step 2: 交由 T3 Agent 翻译并保存原始 JSON

将每个 unit 的输出保存为纯 JSON：

```
work/translation-raw/<paperId>.<unitId>.json
```

### Step 3: 合并与 6 条质量闸门校验

```bash
pnpm exec tsx scripts/build-translation.ts cet4-2025-12-1
pnpm exec tsx scripts/build-translation.ts cet4-2025-12-1 --write
pnpm exec tsx scripts/build-translation.ts cet4-2025-12-1 --write --allow-warnings
```

6 条质量闸门：
1. `[ERROR]` 键集 100% 精确对齐（`reading.sentences`、`reading.questions` 的 `promptZh`/`options`、`banked_cloze` 的 `wordBank[unitId]`）。
2. `[ERROR]` 非空、含中文字符、非英文原文照抄、无提示词/格式废话泄露（````、`"sentences"`、`以下是翻译`、`Here is`、`Sure,`）。
3. `[ERROR]` 选词填空占位符守卫（原句每个 `{{N}}` 严格对应译文 `【N】`）。
4. `[ERROR]` 篇内重复句检测（同 unit 内不同原文句子产出完全相同译文直接阻断）。
5. `[WARN]` 中英长度比异常（对 > 6 词句子检查 `zhChars / enWords` 是否超出 `[0.7, 4.5]`）。
6. `[WARN]` 关键数字/年份/百分比/货币丢失（同时兼容阿拉伯数字与中文数字表达）。

### Step 4: 返修流程

- 任何 `ERROR` 会阻断 `--write` 写入（exit code `1`），需修复对应 `work/translation-raw/<paperId>.<unitId>.json` 后重跑。
- 若 `ERROR === 0` 但存在 `WARN`：`build-translation.ts` 会打印每条异常的 `sentence.id`、英文原文与当前译文（传入 `--write` 时可落盘，无 `--allow-warnings` 时 exit code 为 `2`）。将异常句清单交给更强模型复核返修后重跑即可；若人工确认属合理意译，可加 `--allow-warnings` 放行。

### Step 5: 仓库级校验与同步 R2

```bash
pnpm check:translations
pnpm validate:papers
pnpm upload:content        # 同步 papers / reviews / translations 到 R2 CONTENT 桶
```
