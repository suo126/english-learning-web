## 体验场景

考生固定用「考试模式」刷整套卷。今天打开 2025 年 6 月第 1 套，选考试模式做完听力；明天打开 2024 年 12 月第 2 套，界面又是「精学模式」，得再点一次；同一套卷里从听力切到阅读，模式又回到精学——因为记忆是按"篇目"存的，没做过的那一篇一律从精学开始。

用户原话：「每次默认都要修改模式，如果我刚开始点考试模式，证明我一直都需要用考试模式就不能换。」

## 实际现象（`main` @ `09582606` 核实）

1. **记忆粒度 = 卷 × 篇**：`src/lib/practice/modes.ts` L63-L66 `getUnitModeStorageKey(paperId, unitId)` → `cet4-mode:${paperId}:${unitId}`。
2. **写入**：`PracticeWorkspace.tsx` L1000-L1016 `applyModeChange` 只写当前 unit 的键；另有两处强制写 `study`（L1548 重置、L1090 首次读听力原文）。
3. **读取**：L416-L430 `readUnitModeFromStorage`，键不存在直接 `return "study"`；L960-L975 `switchUnitOrPart` 每次切篇都重新读，未访问过的篇目一律精学。
4. **没有全局兜底键**：`grep -o "cet4-[a-z-]*"` 全仓只有 `cet4-draft` / `cet4-last-paper` / `cet4-mode` / `cet4-review-*`，不存在 `cet4-default-mode`。
5. **UI 自己承认按篇记忆**：模式菜单标题写「当前篇目独立模式（自动记忆）」（L1748）。
6. **从首页进新卷必然落到精学**：首页卡片链接是 `/practice/${id}?part=reading` 等（`PaperLibraryClient.tsx` L481-L508），不带 `mode`；而 `?mode=` 只在显式带参时生效（L245-L260、L447-L500）。于是"新卷 + 无记录"= study。

## 期望行为

按 Gemini 裁决，优先级如下：

```
URL ?mode=（仅当次生效，不污染全局）
  > localStorage cet4-paper-mode:${paperId}（该卷上次选定的模式）
  > localStorage cet4-default-mode（全局默认，用户每次显式切换时同步更新）
  > "study"
```

1. 用户在任何页面显式切换模式 → 同时写 `cet4-paper-mode:${paperId}` 与 `cet4-default-mode`；旧的篇级键 `cet4-mode:${paperId}:${unitId}` 保留读取兼容（读到就用，写时同步），避免老用户配置丢失。
2. 打开任何没记录的卷 / 篇 → 用 `cet4-default-mode`，不再硬编码 `study`。
3. 记住的模式不可用时，回退必须**显式**，不能静默：
   - 记住 `exam` 但本卷没有可播音频 → 保留现有「确认跳过听力并进入考试」弹层（L1028-L1080 已有），确认后进入考试态；
   - 记住 `wrong` 但本卷无未解决错题 → 顶部 toast「本篇暂无未解决错题，已切到精学」，再回退 `study`。
4. 记住 `exam` 只切考试态 UI，**不自动开始播放**，仍须用户点「开始考试播放（整卷连播）」——自动播放在浏览器里也不可靠，且用户需要自己按下"开考"的心理锚点。
5. 首次使用（无任何记录）→ `study`，不弹提示。

## 验收标准

- [ ] A 卷选考试模式 → 打开 B 卷，直接是考试模式（无需再点）。
- [ ] A 卷选考试模式 → 切到 A 卷阅读篇，仍是考试模式；刷新后仍是。
- [ ] 用 `?mode=study` 链接临时以精学打开，但不改写全局默认（再开新卷仍是考试）。
- [ ] 全局默认 `exam`、打开无音频卷：出现跳过听力弹层；确认后进入考试态且不自动播放。
- [ ] 全局默认 `wrong`、打开无错题卷：有可见提示且落在精学，不出现空白错题页。
- [ ] 清除 localStorage 后新访客行为与今天一致（study）。
- [ ] 单元测试覆盖优先级函数：四层 fallback + 两种"不可用"回退。

## 非目标

- 不做服务端账号级模式设置（跟随现有 localStorage 草稿体系，等用户体系落地再说）。
- 不改 `STUDY_MODE_LIST` 的五种模式定义与描述文案。

---
*方案已在 Gemini 博弈窗口过一轮裁决（四层优先级 + 显式回退 + 不自动播放）。*
