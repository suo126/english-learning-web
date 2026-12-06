## 体验场景

刷到 2024 年 6 月第 3 套的仔细阅读第 2 篇，想回卷库换一套做；点顶栏「首页 / 卷库」回来——卷库回到最顶上，列表只剩默认 12 套，刚才那套如果排在 12 名以后根本不在页面上，也没有任何"你刚才在这套"的记号，只能重新翻年份筛选、往下找。

用户原话：「每次从练习中退出后，就回到了初始位置，回不到我刚刚练习的卷子那个位置，应该要做好这种标记，方便用户使用。」

## 实际现象（`main` @ `09582606` 核实）

1. **只渲染前 12 张**：`PaperLibraryClient.tsx` L106 `INITIAL_VISIBLE_COUNT = 12`，L249-L252 `isFiltering || showAll ? filteredPapers : filteredPapers.slice(0, 12)`，`showAll` 是组件内 `useState(false)`。
2. **筛选全是易失状态**：`query / selectedYear / selectedType` 均为 `useState`（L113-L116），组件卸载即清零。
3. **无滚动恢复、无锚点**：整个文件没有 `scrollIntoView` / `scrollY` / `sessionStorage`；卡片 `<article>`（L413）既没有 `id` 也没有 ring 高亮。唯一的"最近"线索是页首 banner「最近练习：… 继续上次刷题」（L255-L275），而它指向的那张卡可能在 12 张之外，banner 本身也不带任何定位。
4. **只记到卷**：`PracticeWorkspace.tsx` L505-L512 只写 `cet4-last-paper = paper.id`，没有 part / unit / question。首页 banner（`PaperLibraryClient.tsx` L129）与顶栏「刷题台」（`TopNav.tsx` L18-L31）都只读这个键。
5. **续练落点错**：点「继续上次刷题」→ `/practice/${id}`（不带 part），`PracticeWorkspace.tsx` L200-L210 `initialSelection` 默认 `part = "reading"`、`unitId = 第一篇阅读`。所以即便同一套卷，也回不到刚才那篇听力/阅读。

## 期望行为

按 Gemini 裁决：状态存 localStorage（跨页面与刷新都稳），首帧先展开到目标卷，再恢复滚动与高亮。

1. **卷库状态** `cet4-library-state` = `{ query, selectedYear, selectedType, showAll, scrollY }`：离开卷库（点进任意卷 / 卸载）时写入，挂载时读回并初始化。
2. **上次位置** `cet4-last-position` = `{ paperId, part, unitId, questionId, updatedAt }`：练习页在切篇 / 切题 / 卸载时更新；保留旧键 `cet4-last-paper` 读取兼容。
3. **首帧展开**：若目标卷索引 ≥ `INITIAL_VISIBLE_COUNT`，直接以"已展开"渲染（不要把 `showAll` 初值留 false 再跳，避免闪动）。
4. **定位与高亮**：目标卷卡加 `id="paper-${paperId}"` + 琥珀色 ring + 角标「上次练到这里 · 第 N 题」；在 `useLayoutEffect` / 双 `requestAnimationFrame` 后恢复 `scrollY`，若与目标卡冲突则以目标卡 `scrollIntoView({ block: "center" })` 为准。
5. **续练直达**：banner 与卡片「继续上次刷题 / 继续刷题」带上 `?part=&unit=&q=`，落回上次篇目与题号。
6. **显式返回**：练习页顶部加「返回卷库」按钮（与顶栏同语义），不再只能靠顶栏 Logo / 导航离开。
7. 首次访问无 `cet4-library-state`：行为与今天一致（默认 12 张、无高亮）。

## 验收标准

- [ ] 在排名 12 之后的卷（如 2020 年某套）练到第 5 题 → 点「返回卷库」→ 同一滚动位置、目标卡高亮并带题号角标。
- [ ] 刷新首页后仍保持筛选条件、展开状态与滚动位置。
- [ ] 点「继续上次刷题」落到上次的 part / unit / question（URL 参数可见），不是阅读第一篇。
- [ ] 首屏不出现"先 12 张后跳变"的闪烁（录屏或 CLS 观测）。
- [ ] 清空 localStorage 后回到默认 12 张、无高亮的初始态。
- [ ] 顶栏「首页 / 卷库」与「返回卷库」行为一致。

## 非目标

- 不做"最近 5 套"历史列表（可另开 issue）。
- 不改卷库的筛选维度与卡片信息。
- 不动首页 `force-static` 结构：全部在客户端水合后恢复。

---
*方案已在 Gemini 博弈窗口过一轮裁决（localStorage 存状态、首帧展开、锚点高亮 + 续练带 part/unit/q）。*
