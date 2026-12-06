## 体验场景

打开任意有听力的卷子，切到「考试模式」，点「开始考试播放（整卷连播）」，准备按真实考场节奏只靠耳朵听题。结果右侧题目卡上，每一题的**题干**（如 `Where was the black cat found?`）连同四个选项一起摊在眼前，连「点击选答案 · 右键或点右侧划线图标可排除干扰项」的精学提示也照旧。

真实四级卷面只印 A/B/C/D 四个选项，题干是录音在短文结束后念出来的。现在等于把问题提前告诉了考生：不用听懂短文，照着题干里的关键词去音频里捞词就能选，模考的「听力理解」被降级成「关键词匹配」。

## 实际现象（`main` @ `09582606` 核实）

**1）原文隐藏了，题干没隐藏**

`src/components/practice/ListeningPlayer.tsx`

- L215-L232：`isStrictBlindExam` / `canInteractAnswer` 只决定"未交卷时可作答"，`hideScriptCompletely` 只作用于左侧原文区（L1290 附近），右侧题卡没有对应分支。
- L2035-L2041：题卡**无条件**渲染 `q.prompt`：

  ```tsx
  {q.prompt && (
    <p className="text-sm font-medium leading-snug text-[var(--ink)]">
      <TokenizedText text={q.prompt} allowWordLookup={allowWordLookup} onWordClick={onWordClick} />
    </p>
  )}
  ```

  同一段代码被 `study / exam / wrong` 三种模式共用。
- L1986：顶部提示固定写「点击选答案 · 右键或点右侧划线图标可排除干扰项」，考试模式也不换口径。
- L2100-L2170：A/B/C/D 与「划掉排除」按钮随 `canInteractAnswer` 渲染，考试模式全部可用。

**2）渲染层可复现**

`?part=listening&mode=exam` 的已保存页面 `run/practice-exam-listening.html`：左侧是「考试模式已隐藏听力原文」，右侧同时出现 `Where was the black cat found?`、`What will Fayetteville witness in less than a month?` 等题干与全部选项。即"隐藏原文"做到了，"隐藏题干"没有。

**3）数据层**

`src/generated/sessions/cet4-*.json` 里每道听力题都带完整 `prompt`（例：`cet4-2025-06-1` 的 q1 = `How did Tariq make corn taste better?`），前端拿到就画。

## 期望行为

按 Gemini 裁决（2026-12-06 博弈窗口）：**考试模式隐藏题干、只留选项；阅读保留题干**（纸质阅读卷本来就印题干）。

| 模式 / 元素 | 听力题干 `q.prompt` | 听力选项 + 作答 + 划除 | 阅读题干 | 阅读选项 + 作答 + 划除 |
|---|---|---|---|---|
| 考试模式（未交卷） | 隐藏，替换为「第 N 题 · 听音作答」 | 保留 | 保留 | 保留 |
| 精学 / 解析 / 错题 / 交卷后 | 保留 | 保留 | 保留 | 保留 |

具体要求：

1. `studyMode === "exam" && !unitSubmitted` 时，题卡不渲染 `q.prompt` / `q.promptZh`，位置留一行占位：「第 N 题 · 题干在录音中朗读」。
2. 选项、点击作答、划掉排除**全部保留**——真实考场允许在卷面划选项，不属于泄题。
3. 考试模式顶部提示改成考场口径（如「模拟考场 · 点击选项作答；题干在录音末尾朗读」），不再出现"右键划线排除干扰项"这类精学话术。
4. 交卷后（`unitSubmitted`）自动恢复题干，与现有 AnswerReviewPanel、定位句回听一致。
5. 阅读（`src/components/practice/TokenReader.tsx` L1095-L1105）**不动**：题干保留，只把考试模式提示文案换成考场口径。

## 验收标准

- [ ] `?part=listening&mode=exam` 未交卷时，DOM 与可见文本中不存在任何 `q.prompt` 内容（页面源码 grep + 浏览器内搜索双重验证）。
- [ ] 同页仍是 4 个选项、可作答、可划掉排除，键盘与触屏都能操作。
- [ ] 交卷后题干、解析、定位句回听全部回来。
- [ ] 精学 / 解析 / 阅读模式渲染与今天一致（截图对比）。
- [ ] 阅读考试模式仍显示题干（回归用例）。
- [ ] 加一条 e2e：exam 模式下断言 `queryByText(stem) === null`，交卷后 `!== null`。

## 非目标

- 不隐藏选项（真实卷面印选项）。
- 不改 `src/generated/sessions/*.json` 的数据结构：题干仍随包下发供交卷后复盘，这不是安全边界。
- 不动整卷连播、交卷、判分逻辑（相关设计见已关闭的 #1）。

---
*代码位置与渲染证据均可复核；方案已在 Gemini 博弈窗口过一轮裁决。*
