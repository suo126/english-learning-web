# API、判分与 37 套真题数据质量体检报告 (`docs/qa-issues-api.md`)

> 实测对象：`http://127.0.0.1:3000` 在线接口 + `content/papers/cet4-202*/paper.json`（37 套真题）

### Issue #A1: [P0] 只做单篇/部分题目点「交卷并判分」，会把未做的 50 道「未答」题全部灌入错题本
- **严重程度 & 标签**：`P0 Bug` · `api` `ux` `review`
- **复现路径 / 现场观察**：
  - 向 `POST /api/attempts` 提交 `paperId: "cet4-2024-12-1", scope: "full"` 且仅作答 3 题（`q1`, `q2`, `q46`）。
  - 实测结果：`objectiveCorrect: 2/55`、`projectedTotal710: 20`，同时 `wrong_questions` 表被一次性写入 **52+ 条 `userAnswer: "未答"` 的记录**。
- **用户痛点**：备考学生经常一次只刷一篇仔细阅读（5 题）或一段听力（2–4 题），点交卷看对错后打开 `/review` 错题本，发现被整套卷其余几十道根本没做过的题刷屏，错题本彻底失去复盘价值。
- **期望行为与修复建议**：
  1. `POST /api/attempts` 中，跳过 `userAnswer === "未答"` 的题不写入 `wrong_questions`（仅将真正作答且选错的题计入错题本）；
  2. 刷题台底部区分「提交当前篇判分（按当前 `unitId` 计分）」与「整卷交卷」，避免只刷 1 篇阅读却显示“正确 5/55 · 估分 65 分”的挫败感。

### Issue #A2: [P1] 37 套批量入库真题中存在 46 处英文缩写误断句（`Mr.` / `Mrs.` / `Dr.` / `U.S.`）
- **严重程度 & 标签**：`P1 Data Quality` · `data` `listening` `reading`
- **复现路径 / 现场观察**：
  - 全量扫描 37 套真题发现 46 处句尾落在常见英文缩写上，例如 `cet4-2020-09-1` 的 `"Hello, Mr."`、`cet4-2020-12-1` 的 `"Thank you, Mrs."`、`cet4-2020-09-2` 的 `"...immigrating to the U.S."`。
  - 在听力逐句卡片视图（`ListeningPlayer`）中，这类误断句会把一句话生生拆成上下两个独立句子卡片。
- **期望行为与修复建议**：
  - 在 `scripts/batch-ingest-2020-2025.py` 的 `split_sentences()` 中屏蔽常见缩写词后断句（`Mr./Mrs./Ms./Dr./Prof./St./U.S./No./vs./etc.`），并对已归档的 37 套 `paper.json` 执行一次性无损合句修复。

### 其余安全与接口边界检查（已通过）
- 路径穿越检查：`/api/papers/..%2Fpackage.json` → `404`；`/api/papers/cet4-2024-12-1/audio?file=../../package.json` → `404`。
- 音频 Range 边界：`bytes=999999999-` → `416`；`bytes=0-` → `206`。
- 非法查词入参：空字符串与纯数字均返回 `400`。
- 37 套真题未检出 HTML 实体乱码（`htmlEntityHits: 0`）、重复选项（`0`）、空题干（`0`）或选词空位粘连（`0`）。
