# CET-4 Studio 架构设计文档 (`docs/architecture.md`)

> 定位：个人本地优先（Local-First）的大学英语四级（CET-4）刷题与精读工作台。  
> 子项目路径：`apps/cet4-studio`

---

## 1. 技术选型与核心原则

### 技术栈
- **应用框架**：Next.js (App Router) + React + TypeScript + Tailwind CSS
- **本地动态存储**：SQLite (`apps/cet4-studio/data/studio.db`) + Drizzle ORM
- **数据校验**：Zod（作为 `paper.json` 的唯一结构契约，运行时与离线校验脚本共用）
- **LLM 接入层**：统一兼容标准 OpenAI Chat Completions 协议，通过 `.env.local` 配置：
  - `LLM_BASE_URL`（如 `https://api.openai.com/v1` / DeepSeek / OpenRouter / 本地 Ollama）
  - `LLM_API_KEY`
  - `LLM_MODEL`

### 五大架构原则
1. **动静分离**
   - **静态内容（真题包）**：不进数据库，以文件系统目录存放在 `apps/cet4-studio/content/papers/<paperId>/` 下（含 `paper.json` 与音频 `audio.mp3` / `audio.wav`），通过服务端 API（含音频 HTTP Range 流式传输）按需读取。
   - **动态数据（个人学习资产）**：存放在本地 SQLite（`data/studio.db`），包括作答记录、错题本与笔记、生词本、查词缓存、AI 解析/批改缓存。
2. **离线洗题管线（无网页导入 UI）**
   - 原始外部真题先放入 `apps/cet4-studio/raw/<paperId>/`（`raw.md` + `*.mp3`），由 `scripts/batch-convert.ts` 调用轻量级模型（强制 JSON Mode）或子 Agent 产出 `paper.draft.json` 转换为 **Core 层 `paper.json`**，自动触发 `scripts/validate-paper.ts` 校验，通过后归档至 `content/papers/<paperId>/`。
3. **极简三入口导航 + 轻量级查词缓存**
   - 全局导航仅保留 3 块：`首页/卷库 (/)`、`刷题台 (/practice/[paperId])`、`错题与生词本 (/review)`。
   - 取消重型本地词库：查词时优先命中 SQLite `dict_cache`，未命中则请求外部免费词典 API（并可选补充简明中文释义），回写缓存后即永久离线可用。
4. **做题态 vs 复盘态双态交互**
   - **阅读 (`TokenReader`)**：做题态支持左文右题、选项右键划掉排除、点击单词弹释义并一键加入生词本；交卷进入复盘态后解锁逐段/全局双语对照、定位句（`evidenceSentenceIds`）高亮跳转与 AI 精讲。
   - **听力 (`ListeningPlayer`)**：支持倍速播放与原文遮盖盲听（单句点击偷看）；检测到 `paper.json` 含句级时间戳时启用点句跳转与单句循环；缺失时间戳时自动优雅降级为普通进度条 + 手动 A-B 复读。
5. **个人数据可导出**
   - `/review` 页面内置「一键导出 Markdown」，将错题复盘（含个人笔记）与生词本打包下载为 `.md` 文件，便于归档到 Obsidian / Notion 等外部工具。

---

## 2. 目录结构

```text
apps/cet4-studio/
├── content/
│   └── papers/
│       └── sample-cet4/                 # 示例真题包（原创模拟卷）
│           ├── paper.json               # 符合 PaperSchema 的标准试卷描述
│           └── audio.wav / audio.mp3    # 听力模拟音轨
├── raw/
│   ├── README.md                        # 原始真题暂存规范（raw.md + 独立 *.mp3）
│   └── <paperId>/                       # 待转换真题目录（转换校验通过后归档至 content/papers/）
├── data/
│   └── studio.db                        # 本地 SQLite 动态库（.gitignore 忽略）
├── scripts/
│   ├── validate-paper.ts                # 校验 content/papers 下所有 paper.json 与音轨
│   └── batch-convert.ts                 # raw/ -> 轻量 LLM JSON Mode / --from-draft -> 校验归档
├── src/
│   ├── app/
│   │   ├── layout.tsx                   # 极简三入口顶栏布局
│   │   ├── page.tsx                     # 首页 / 卷库
│   │   ├── practice/[paperId]/page.tsx  # 刷题台（写作 / 听力 / 阅读 / 翻译）
│   │   ├── review/page.tsx              # 错题与生词本 + 一键导出 Markdown
│   │   └── api/
│   │       ├── papers/route.ts                     # 列出静态卷库 + 合并最近作答进度
│   │       ├── papers/[paperId]/route.ts           # 读取单套 paper.json
│   │       ├── papers/[paperId]/audio/route.ts     # 音频流接口（支持 Range 拖动与 A-B 复读）
│   │       ├── dict/route.ts                       # 查词接口（SQLite 缓存优先 + 外部免费词典）
│   │       ├── attempts/route.ts                   # 提交作答、自动判分、同步错题本
│   │       ├── review/wrong/route.ts               # 错题查询、笔记更新、状态切换
│   │       ├── review/vocab/route.ts               # 生词增删改查
│   │       ├── export/markdown/route.ts            # 一键导出 Markdown
│   │       └── ai/explain/route.ts                 # 客观题 AI 精讲（带 ai_cache）
│   ├── components/
│   │   ├── layout/TopNav.tsx
│   │   ├── practice/
│   │   │   ├── PracticeWorkspace.tsx    # 做题态 / 复盘态总控、分部切换、底部答题卡
│   │   │   ├── TokenReader.tsx          # 阅读器：Token 点词、右键排除、定位句高亮、双语开关
│   │   │   ├── WordPopover.tsx          # 点词释义浮层 + 一键加入生词本
│   │   │   ├── ListeningPlayer.tsx      # 听力精听：句级同步 / 自动降级手动 A-B 复读
│   │   │   ├── WritingView.tsx          # 写作作答 + 范文复盘（二期接入 AI 15 分制批改）
│   │   │   └── TranslationView.tsx      # 翻译作答 + 逐句参考复盘（二期接入 AI 15 分制批改）
│   │   └── review/ReviewClient.tsx      # 错题本、生词本自测与 Markdown 导出
│   └── lib/
│       ├── schema/paper.ts              # paper.json 唯一 Zod Schema 定义
│       ├── db/schema.ts                 # Drizzle SQLite 表定义
│       ├── db/index.ts                  # SQLite 连接与自动建表初始化
│       ├── papers/loader.ts             # 服务端静态真题包读取器
│       ├── scoring/cet4.ts              # 客观题自动判分与四级 710 分制估分
│       ├── dict/service.ts              # 词典缓存查询与外部免费 API 适配
│       └── ai/client.ts                 # OpenAI 兼容协议封装 + ai_cache 读写
├── drizzle.config.ts
├── .env.example
└── package.json
```

---

## 3. `paper.json` 核心 Zod Schema 设计（Core 必填 + Enriched 可选）

唯一源码定义位于 `apps/cet4-studio/src/lib/schema/paper.ts`（目录级校验位于 `src/lib/schema/validate-dir.ts`）。为方便轻量级子 Agent 批量入库且避免格式过重，Schema 严格分为两层：
- **Core 层（批量入库必填）**：试卷元数据、各模块题干、选项、正确答案、原文文本（`en` / `sourceZh`）、音频文件名（支持单元级独立 `audioFile` 或卷级共享 `audioFile`）。
- **Enriched 层（全部 `.optional()`，按需增强）**：`evidenceSentenceIds`（出题定位句）、逐句中文翻译（`zh` / `promptZh`）、逐题精讲（`explanation`）、写作审题要点与范文（`outlinePoints` / `modelEssay`）、翻译参考译文与拆解（`referenceEn` / `sentenceBreakdown`）、句级时间戳（`startMs` / `endMs`）。缺失时不报错，复盘态点击「AI 精讲」按需调用 LLM 生成并缓存至 `ai_cache`。
- **听力双轨音频兼容**：每个 `ListeningUnit` 可独立挂载自己的 `audioFile`（如 `section-a-1.mp3`，默认从 `0ms` 播放至结束），也可省略单元 `audioFile` 继承 `parts.listening.audioFile` 并配合 `audioStartMs` / `audioEndMs` 切片；缺少句级时间戳时 `ListeningPlayer` 静默走手动 A-B 复读模式。

### 3.1 基础原子结构

| 结构 | 字段 | 类型 | 必填 | 说明 |
| :--- | :--- | :--- | :---: | :--- |
| **`Sentence`** | `id` | `string` | 是 | 卷内唯一句子 ID（如 `"r-c1-p1-s2"`、`"l-a1-s3"`） |
| | `en` | `string` | 是 | 英文原句（选词填空空位统一用 `{{题号}}` 占位，如 `{{26}}`） |
| | `zh` | `string` | 否 | 中文译文（复盘态双语对照展示） |
| | `speaker` | `string` | 否 | 说话人标签（如长对话 `"M"` / `"W"`） |
| | `startMs` | `number (int ≥ 0)` | 否 | 音频起始毫秒（听力句级同步） |
| | `endMs` | `number (int > startMs)` | 否 | 音频结束毫秒（听力句级同步） |
| **`Paragraph`** | `id` | `string` | 是 | 段落 ID |
| | `label` | `string` | 否 | 展示标签（长篇阅读为 `"A"` ~ `"J"`） |
| | `sentences` | `Sentence[]` | 是 | 句列表（至少 1 句） |
| **`Option`** | `key` | `string` | 是 | 选项键（如 `"A"`–`"D"` 或选词库 `"A"`–`"O"`） |
| | `text` | `string` | 是 | 选项英文文本 |
| | `zh` | `string` | 否 | 选项中文译文 |
| **`ObjectiveQuestion`** | `id` | `string` | 是 | 卷内唯一题目 ID（如 `"q1"`, `"q26"`, `"q46"`） |
| | `number` | `number (int ≥ 1)` | 是 | 四级标准题号（1–55） |
| | `prompt` | `string` | 否 | 题干（仔细阅读/听力/长篇匹配必填；选词填空可省略） |
| | `promptZh` | `string` | 否 | 题干中文译文 |
| | `options` | `Option[]` | 否 | 独立选项（听力、仔细阅读必填；选词/长篇复用词库或段标） |
| | `answer` | `string` | 是 | 正确答案键（必须命中选项/词库/段标） |
| | `evidenceSentenceIds` | `string[]` | 否 | 定位句 ID 列表（复盘高亮 & 听力跳播依据） |
| | `explanation` | `string` | 否 | 预置解析文本（可选，亦可通过 AI 精讲动态生成并缓存） |
| | `scoreWeight` | `number` | 否 | 分值权重（默认按四级标准：新闻/对话/长篇 7.1，篇章/仔细 14.2，选词 3.55） |

### 3.2 四大题型结构

```ts
// 顶层 PaperSchema 概要（完整实现见 src/lib/schema/paper.ts）
{
  schemaVersion: "1.0",
  id: "sample-cet4",                      // 必须与目录名 content/papers/<id> 一致
  examType: "cet4",                       // "cet4" | "cet6"
  title: "大学英语四级 · 原创示例模拟卷",
  year: 2026,
  month: 6,
  setNumber: 1,
  difficulty: "medium",                   // "easy" | "medium" | "hard"
  tags: ["示例卷", "全题型"],
  parts: {
    // Part I: 写作
    writing?: {
      id: string,
      title: string,
      directions: string,
      topicType?: string,                 // 议论文 / 应用文 / 图表作文
      timeLimitMinutes: number,           // 默认 30
      minWords: number,                   // 默认 120
      maxWords: number,                   // 默认 180
      outlinePoints?: string[],           // [Enriched] 审题与立意要点（可选）
      modelEssay?: Paragraph[]            // [Enriched] 分段范文（可选）
    },

    // Part II: 听力
    listening?: {
      title: string,
      timeLimitMinutes: number,           // 默认 25
      audioFile?: string,                 // 卷级共享音频（若各单元已独立指定 audioFile 可省略）
      units: Array<{
        id: string,
        section: "section_a" | "section_b" | "section_c",
        sectionLabel: string,             // 如 "Section A · 短篇新闻"
        title: string,
        directions?: string,
        audioFile?: string,               // 单元独立音频（如 "sec-a-1.mp3"，默认 0ms 播到结尾）
        audioStartMs?: number,            // [Enriched/共享音轨] 切片起点
        audioEndMs?: number,              // [Enriched/共享音轨] 切片终点
        transcript: Paragraph[],          // 听力原文（句级 zh/startMs/endMs 均可选）
        questions: ObjectiveQuestion[]
      }>
    },

    // Part III: 阅读（判别联合）
    reading?: {
      title: string,
      timeLimitMinutes: number,           // 默认 40
      units: Array<
        | { type: "banked_cloze", id, sectionLabel, title, directions?, wordBank: Option[], paragraphs: Paragraph[], questions: ObjectiveQuestion[] }
        | { type: "long_reading", id, sectionLabel, title, directions?, paragraphs: Paragraph[], questions: ObjectiveQuestion[] }
        | { type: "careful_reading", id, sectionLabel, title, directions?, paragraphs: Paragraph[], questions: ObjectiveQuestion[] }
      >
    },

    // Part IV: 翻译
    translation?: {
      id: string,
      title: string,
      directions: string,
      topicTag?: string,
      timeLimitMinutes: number,           // 默认 30
      sourceZh: string,
      referenceEn?: string,               // [Enriched] 参考译文（可选）
      sentenceBreakdown?: Array<{ id, zh, refEn, notes? }> // [Enriched] 逐句拆解（可选）
    }
  }
}
```

### 3.3 离线校验规则（`scripts/validate-paper.ts`）
校验脚本除执行 Zod 结构检查外，还会做以下交叉一致性校验：
1. `paper.id` 与所在文件夹名称完全一致。
2. 全卷 `sentence.id`、`question.id`、`unit.id` 全局不重复。
3. 所有 `evidenceSentenceIds` 均指向当前单元内真实存在的 `sentence.id`。
4. 答案合法性：听力与仔细阅读 `answer` 命中 `options[].key`；选词填空命中 `wordBank[].key`；长篇阅读命中段落 `label`。
5. 时间戳单调性：若某句带有 `startMs`/`endMs`，必须满足 `endMs > startMs`，且同单元内按顺序递增；同时校验声明的 `audioFile` 在磁盘真实存在。

---

## 4. SQLite 动态库 Schema (`data/studio.db`)

使用 Drizzle ORM 管理以下 5 张表（服务启动时自动 `CREATE TABLE IF NOT EXISTS`，零手动迁移门槛）：

| 表名 | 用途 | 核心字段 |
| :--- | :--- | :--- |
| `attempts` | 历次交卷记录 | `id`, `paper_id`, `scope`, `mode`, `answers_json`, `eliminated_json`, `objective_correct`, `objective_total`, `estimated_score`, `duration_sec`, `submitted_at` |
| `wrong_questions` | 错题本与个人笔记 | `id`, `paper_id`, `paper_title`, `unit_id`, `unit_title`, `part_type`, `question_id`, `question_number`, `prompt_snapshot`, `user_answer`, `correct_answer`, `wrong_count`, `status (unresolved/resolved)`, `note`, `updated_at`（唯一索引：`paper_id + question_id`） |
| `vocab_entries` | 生词本 | `id`, `word (unique)`, `phonetic`, `meaning`, `context_sentence`, `paper_id`, `unit_id`, `note`, `mastered`, `created_at`, `updated_at` |
| `dict_cache` | 查词离线缓存 | `word (PK)`, `phonetic`, `audio_url`, `zh_summary`, `meanings_json`, `source`, `fetched_at` |
| `ai_cache` | AI 解析与批改缓存 | `cache_key (PK)`, `kind`, `model`, `content_json`, `created_at` |

---

## 5. 数据流与核心交互设计

### 5.1 查词与缓存流程
```mermaid
flowchart LR
  Click["点击 TokenReader 单词"] --> API["GET /api/dict?word=xxx"]
  API --> Cache{"命中 SQLite dict_cache?"}
  Cache -- 是 --> Return["直接返回（离线秒开）"]
  Cache -- 否 --> Ext["请求免费外部词典 API<br/>(dictionaryapi.dev + 简明释义)"]
  Ext --> Save["写入 SQLite dict_cache"]
  Save --> Return
```

### 5.2 听力播放降级逻辑
```mermaid
flowchart TD
  Load["加载 ListeningUnit"] --> HasTS{"transcript 句子含 startMs/endMs?"}
  HasTS -- 是 --> Sync["句级同步模式<br/>• 播放自动高亮当前句<br/>• 点击句子直接跳转<br/>• 单句循环 + 题干定位回听"]
  HasTS -- 否 --> Fallback["优雅降级模式<br/>• 标准音频进度条<br/>• 手动设置 A 点 / B 点循环复读"]
  Sync --> Mask["均支持：倍速调节 + 原文遮盖盲听（点单句偷看）"]
  Fallback --> Mask
```

### 5.3 Markdown 导出 (`/review`)
点击「一键导出 Markdown」请求 `GET /api/export/markdown`，服务端从 SQLite 汇总：
- 按试卷分组的错题列表（题号、题干、我的误选 vs 正确答案、错误次数、掌握状态、个人笔记）
- 生词本表格/列表（单词、音标、释义、例句/语境、笔记、掌握状态）

返回 `Content-Disposition: attachment; filename="cet4-review-YYYY-MM-DD.md"`。

---

## 6. 分期路线图

### 第一期（当前实施 · 核心闭环）
- 完成 `docs/architecture.md`、`paper.json` Zod Schema 与 Drizzle SQLite Schema。
- 初始化 `apps/cet4-studio` 骨架与原创示例真题包 `content/papers/sample-cet4/`（含写作、听力模拟音轨与句级时间戳 + 无时间戳降级演示单元、选词/长篇/仔细三类阅读、翻译）。
- 提供 `scripts/validate-paper.ts` 离线校验工具。
- 打通完整闭环：首页/卷库 → 刷题台（阅读 `TokenReader` + 听力 `ListeningPlayer` + 写作/翻译草稿与参考复盘 + 答题卡自动判分与 710 分制估分）→ 查词缓存 + 生词本 → `/review` 错题/生词管理与一键导出 Markdown。
- 预留 OpenAI 兼容协议封装与客观题 AI 精讲接口（配置 `.env.local` 即可启用，未配置时友好降级提示）。

### 第二期（AI 增强与批量洗题）
- 写作与翻译 AI 批改（四级 15 分制分档评分、扣分点诊断、逐句润色，结果写入 `ai_cache`）。
- 客观题深度 AI 精讲升级（干扰项排除分析 + 高频考点提炼）。
- 落地 `scripts/txt-to-paper.ts`（原始真题文本批量调用 LLM 转标准 `paper.json` 并自动联动 `validate-paper.ts`）与可选的音频句级时间戳对齐脚本。
