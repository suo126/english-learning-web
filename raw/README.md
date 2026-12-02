# 原始真题暂存区 (`raw/`)

本目录用于存放待清洗转换的外部真题原始素材，由 `scripts/batch-convert.ts` 统一扫描、转换为 Core 层 `paper.json`，校验通过后自动归档到 `content/papers/<paperId>/`。

## 目录结构规范

每个待入库试卷单独建一个 **kebab-case** 子目录（目录名即最终 `paper.id`）：

```text
apps/cet4-studio/raw/
├── README.md
└── cet4-2024-06-set1/            # paperId（仅小写字母、数字、连字符）
    ├── raw.md                    # 提取后的纯文本/Markdown（含题干、选项、原文、答案、听力原文）
    ├── section-a-1.mp3           # 独立切分的单元音频（推荐，按顺序清晰命名）
    ├── section-a-2.mp3
    └── ...                       # 或整卷单个 audio.mp3
```

## 批处理命令

```bash
# 1. 预览待转换目录与检测到的音频文件（不调用 LLM）
pnpm --filter @vibe/cet4-studio batch:convert -- --dry-run

# 2. 扫描 raw/ 下全部未入库目录，调用轻量级模型（JSON Mode）生成 Core paper.json 并校验归档
pnpm --filter @vibe/cet4-studio batch:convert

# 3. 仅转换指定目录（适合多子 Agent 并行分片）
pnpm --filter @vibe/cet4-studio batch:convert -- cet4-2024-06-set1

# 4. 子 Agent 直接产出 paper.draft.json 后，跳过 LLM 仅校验并归档
pnpm --filter @vibe/cet4-studio batch:convert -- --from-draft cet4-2024-06-set1
```

## 失败排查与重试

- 转换失败时，脚本**不会**污染 `content/papers/`，而是在 `raw/<paperId>/` 下保留：
  - `paper.draft.json`（模型输出的原始草稿）
  - `.last-error.json`（具体 Zod 路径与语义校验报错清单）
- 修复后可直接用 `--from-draft <paperId>` 零成本复检并归档，或直接重跑 `batch:convert <paperId>`。
