# CET-4 Studio Round 2 真机回归验证报告

- **验证环境**：`http://localhost:3000`（基于 Round 1 修复提交 `ffb376d` + `20e851a` 后）
- **测试视口**：
  - **Desktop**：`1280 × 800`
  - **Mobile**：`430 × 932`（`iphone-14-pro-max` portrait）
- **总体结论**：**7 / 7 项全部通过（PASS）**

---

## 回归验证明细表

| 编号 | 验证项 | 覆盖视口 | 结果 | 关键实测证据与现象 |
| :--- | :--- | :--- | :--- | :--- |
| 1 | **Mobile TopNav 单行不换行** | Mobile (`430×932`) | **PASS** | Header 高度 `57px`，`documentElement.scrollWidth === 430`（无横向溢出）。`CET-4 Studio`（w=78, h=19）、`卷库`（w=24, h=16）、`刷题`（w=24, h=16）、`错题本`（w=36, h=16）全部 `clientRectCount: 1` 且 `white-space: nowrap`，单行居中对齐无折行。 |
| 2 | **Home Library 排序、筛选与折叠** | Desktop + Mobile | **PASS** | 首页共收录 38 套真题，首张卡片为 `/practice/cet4-2025-12-1`（`2025年12月英语四级真题 · 第 1 套`），`sample-cet4`（`2026 四级原创示例模拟卷 · 第 1 套`）排在末尾第 38 位；默认仅展示 12 套，底部显示 `展开剩余 26 套真题` 按钮，点击后展开至全部 38 套；联合选择年份 `2024` + 类型 `阅读专练` 精准过滤为 2 套（`2024年12月/6月 · 第 3 套`，显示 `显示 2 / 38 套`）；搜索框输入 `2023年6月` 精准匹配 3 套。 |
| 3 | **WordPopover 交互与移动端停靠** | Mobile + Desktop | **PASS** | 在 `/practice/cet4-2024-12-1?part=reading` 点击 `world`（Mobile）与 `Morrison`（Desktop）：点击弹窗内部 `button[title="朗读发音"]` 或手动释义输入框 `input[placeholder="输入中文释义..."]`（输入 `莫里森`）均**不会关闭弹窗**；Mobile 视口下弹窗固定停靠在 `y: 486, h: 366, bottom: 852`，与底部栏（`y: 876, bottom: 932`）保留 `24px` 间距，其中 `一键加入生词本` 按钮位于 `y: 803, bottom: 835`，完整可见且可点击（点击后成功请求 `POST /api/review/vocab` 并切换为 `已加入生词本`）。 |
| 4 | **Banked Cloze 快速选词与桌面端词库吸顶** | Desktop (`1280×800`) | **PASS** | 在 Section A（`Language Mastery and Aging`）点击文中第 `26` 空按钮，底部弹出 `快速选择第 26 空答案` 抽屉（包含清除按钮及 A–O 共 15 个词条），点击 `B)approximately` 后正文第 26 空即时更新为 `26 B. approximately`。右侧备选词库卡片带有 `lg:sticky lg:top-0 lg:z-10`，位于独立滚动列 `section.lg:overflow-y-auto` 内，滚动右栏至 `scrollTop=400` 时词库顶边始终锁定在 `120px`（容器顶部）保持吸顶。 |
| 5 | **Listening 连续音轨与吸顶播放器** | Desktop + Mobile | **PASS** | 在 `/practice/cet4-2024-12-1?part=listening` 中，播放器 `<section>` 采用 `sticky top-14 z-20`（computed `top: 56px`），Mobile 滚动至 `scrollY=600` 后顶边稳定吸顶在 `56px`；Mobile 下播放控制按钮与进度条分占独立行，时间轴行全宽铺满卡片（滑块宽度 `264px` 居中自适应于两端时间戳之间，无横向溢出）。在 Unit 1 将 `<audio>` seek 至 `45.5s` 并播放后切换至 Unit 2（`?part=listening&unit=l-sec-a-2`），DOM 中 `<audio>` 节点引用完全一致（`sameAudioElement === true`），`currentTime` 持续推进至 `56.05s`（未归零、未中断）。 |
| 6 | **答题卡抽屉、单篇提交与 `/review` 复盘页** | Mobile + Desktop | **PASS** | 点击 `答题卡` 展开总览抽屉（`x: 12, w: 406, right: 418`），按 `听力理解 (2/25)`、`选词填空 (5/10)`、`长篇阅读匹配 (0/10)`、`仔细阅读 (2/10)` 分组展示，抽屉及页面均无横向溢出。在 `cet4-2024-12-1` 阅读 `Section C · Passage Two`（0/5）中作答 2 题（Q51 选 A、Q52 选 A）后点击 `提交本篇`，弹窗提示“本篇已完成 2/5 题，还有 3 题未作答...（未作答题目不会计入错题本）”，确认后切入复盘态；跳转 `/review` 仅展示 2 条错题（第 51 题、第 52 题），**0 条 `"未答"` 项**。切换到 `生词本` 标签页，手动添加表单默认折叠，点击 `手动添加生词` 后正常展开；补充在 `cet4-2025-12-1` 提交错误作答后，`/review` 出现试卷筛选下拉框（`全部试卷（2 套）`），选择 `cet4-2024-12-1` 准确筛出对应 2 条错题。 |
| 7 | **测试数据清理与预览关闭** | API / 环境清理 | **PASS** | 已通过 `DELETE /api/review/wrong?id=...` 删除全部测试错题（id `3, 4, 5, 6, 7`，均返回 HTTP 200），通过 `DELETE /api/review/vocab?id=...` 删除测试生词（id `1`，返回 HTTP 200）。清理后复查 `/api/review/wrong` 与 `/api/review/vocab` 均返回 `0` 条记录，并已调用 `t3_preview_close` 关闭共享预览标签页。 |

---

## 备注

- 本次验证未对 `apps/cet4-studio/` 下任何源码文件进行修改。
- 回归过程中发现 `cet4-2024-12-1` 页面初始已有部分本地作答进度（`9/55`，来源于浏览器/本地练习草稿状态），不影响单篇判分与数据库错题表验证；服务端数据库错题表与生词表在测试前为 `0` 条，测试后已清理归零。
