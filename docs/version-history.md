# 版本与性能台账（2026-12-31 · 轨道 B：B1–B6）

> 记录 2026-12-31 双号 Swarm 轨道 B（`suo126/english-learning-web`）B1–B6 的真实合并 PR、merge SHA、
> GitHub Actions 部署日志里的 Worker gzip 体量，以及合并后公网只读验收得到的首页提速曲线。
> 合并时间均为新加坡时间 SGT（括号内为 UTC）；CI 部署日志的 `Total Upload / gzip` 为线上准绳，
> 本地 `wrangler deploy --dry-run` 因容器构建产物差异通常略小（约 ±8–45 KiB）。

## 一、PR 合并台账

| 波次 | PR | 主题 | 分支 | 合并时间 SGT（UTC） | merge SHA | 规模 | CI 部署 Total Upload / gzip | Worker Version ID | Startup | 单测 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| B1 | [#53](https://github.com/suo126/english-learning-web/pull/53) | 版本化不可变边缘缓存 + 完整卷置顶与止懵提示 | `feat/b1-edge-cache-paper-clarity` | 15:41:52（07:41:52Z） | `e318ee7be6b29ff15a505af1335748c7aa67e5d4` | 17 files · +1307 / −177 | 7686.19 KiB / gzip 1481.03 KiB | `0223e3a8-88b9-4c08-a777-4c5b39cb4001` | 14 ms | 16/16 |
| B2 | [#54](https://github.com/suo126/english-learning-web/pull/54) | 轻量服务端 Sentry（5xx/未处理异常）+ 无听力卷提示条去重 | `feat/b2-worker-sentry-and-polish` | 16:16:33（08:16:33Z） | `1c755122165c89d81d449c29ad69898d4e9c97d7` | 10 files · +1351 / −41 | 8301.51 KiB / gzip 1620.20 KiB | `00861c7a-7310-4c32-b82a-7e6eebbc3522` | 17 ms | 36/36 |
| B3 | [#55](https://github.com/suo126/english-learning-web/pull/55) | 练习页冷启动提速 + 作答草稿防丢加固 + 移动端触控/对比度/截断精修 | `feat/b3-practice-resilience-and-audit` | 17:18:41（09:18:41Z） | `836bd05ab706c14558694d8e03125b1e441fb3b2` | 17 files · +838 / −146 | 8313.22 KiB / gzip 1621.68 KiB | `b0e723a6-6b62-4a98-9d4f-b0b52074c484` | 17 ms | 53/53 |
| B4 | [#56](https://github.com/suo126/english-learning-web/pull/56) | 练习页秒开（非阻塞渲染）+ 只读 GET 零建空游客行 + 迟到合并 | `feat/b4-instant-practice-lazy-guest` | 17:52:11（09:52:11Z） | `69ffc03b3a37f2f22b6aeaa85c380f391aa5f0cd` | 16 files · +2174 / −265 | 8343.46 KiB / gzip 1633.80 KiB | `7c5f1f22-5edb-43ae-a3e5-519d71a441f5` | 21 ms | 61/61 |
| B5 | [#57](https://github.com/suo126/english-learning-web/pull/57) | 听力弱网容错 + 匿名空态引导 + `?mode=wrong`/重新开考防幽灵 + robots/manifest 小体检 | `feat/b5-listening-and-empty-state-polish` | 18:20:45（10:20:45Z） | `1f163ce60bb6cae0b339bf55a273bcc3b699f835` | 18 files · +1142 / −167 | 8386.31 KiB / gzip 1640.98 KiB | `cd169193-ce7f-4b24-8615-4058a950be62` | 15 ms | 73/73 |
| B6 | [#58](https://github.com/suo126/english-learning-web/pull/58)（本 PR） | `?mode=wrong` 复盘快照双态冲突修复 + `/review` 空态导出/打印提示 + `/login` 表单体检 + 版本台账 | `feat/b6-wrong-mode-polish-and-docs` | 待合并（合并后回填） | 代码提交 `8f277422dea1e9fd5cd7de93bd4e388df7bd9e89`（head / merge SHA 以 PR 为准） | 7 files · +703 / −41 | 待 CI 部署后回填（本地 dry-run gzip 1629.76 KiB） | — | — | 86/86 |
| B7 | [#59](https://github.com/suo126/english-learning-web/pull/59) | 错题重考「必看解析」高亮卡 + 可选「一句话错因」（本地）+ 台账与单测 | `feat/b7-wrong-review-gate-and-reason` | 待合并（合并后回填） | 代码提交 `a964f32747b5ea595f35e21888265611f5a5b61d`（head / merge SHA 以 PR 为准） | 12 files · +1820 / −132 | 待 CI 部署后回填（本地 dry-run gzip 1640.31 KiB） | — | — | 100/100 |

## 二、练习页首屏提速曲线（公网只读验收，375×812 移动端视口）

| 阶段 | 练习页 `t_load`（加载态消失） | `t_dom` | 无 cookie 裸探 `/api/me/paper` | 关键手段 |
| --- | --- | --- | --- | --- |
| B3 基线体检（16:22–16:40） | **7.42s / 8.70s**（白屏） | 1.090s | 7.37–8.72s | —（基线） |
| B3 上线后（17:18） | 5.245s 冷 / 2.782s 热 | 1.090s / 0.111s | 3.778s 冷 / 2.552s 热 | 去掉冷 isolate 串行 DB 初始化、懒校验 |
| B4 上线后（17:52） | **1.122s** 首次 / **0.255s** 二次 | 0.622s / 0.119s | **0.060s**（0 Set-Cookie） | 非阻塞渲染 + 只读 GET 零建空游客行 |
| B5 上线后（18:20） | **0.365s**（新部署后首次访问，单 trial） | 0.164s | **0.0635s** | 保持并加固 |
| B6 上线后 | 待合并后复测 | — | — | — |

**总览**：练习页白屏 `7.4–8.7s → 5.25s → 1.12s → 0.365s`（约 20×）。

## 三、Worker gzip 体量台账（CI 部署日志）

| 波次 | Upload（KiB） | gzip（KiB） | 环比 | 说明 |
| --- | --- | --- | --- | --- |
| B1 | 7686.19 | 1481.03 | 基线（B0） | 1024 上限内大幅余量 |
| B2 | 8301.51 | 1620.20 | +139.17 KiB | 服务端 Sentry（`worker.mjs` + `observability-server.ts`） |
| B3 | 8313.22 | 1621.68 | +1.48 KiB | 无新增依赖 |
| B4 | 8343.46 | 1633.80 | +12.12 KiB | 非阻塞渲染与迟到合并 |
| B5 | 8386.31 | 1640.98 | +7.18 KiB | 听力/空态/robots/manifest |
| B6 | 待 CI 部署日志回填 | 1629.76（本地 dry-run，CI 待回填） | +6.12 KiB（对比 B5 本地 1623.64） | 本轮零新增依赖 |
| B7 | 待 CI 部署日志回填 | 1640.31（本地 dry-run，CI 待回填） | +10.55 KiB（对比 B6 本地 1629.76） | 本轮零新增依赖 |

## 四、各波核心改动（一句话版）

- **B1**：`/api/papers/<id>?v=<hash>` 边缘不可变缓存（`public, max-age=31536000, immutable`，`caches.default` 命中 0.06–0.08s）；`/api/papers/catalog` 公共 60s + ETag 304；`public/_headers` 给 `/_next/static/*` 真正 immutable；首页卷库完整卷置顶 + 完整度徽标 + 止懵提示。
- **B2**：服务端 Sentry 只报 5xx/未处理异常（`tracesSampleRate:0`、剥离 cookie/header/body/query/hash）；无听力卷提示条去重。
- **B3**：冷启动提速（`ensureDbReady` 批处理等）；作答草稿防丢（`visibilitychange(hidden)`/`pagehide`/`beforeunload`/提交前 `saveDraftNow()`/提交锁）；`#b84f17` 高对比、44px 触控、不弹原生窗。
- **B4**：练习页非阻塞秒开（试卷先渲染，`/api/me/paper` 后台迟到合并）；只读 GET 全部 `peekIdentity` 匿名空态零 DB 零 Set-Cookie；新增 `late-hydrate.ts`。
- **B5**：听力弱网 15s 超时覆盖 `loading|buffering`、重试换 URL 并回原进度、`audio.play()` 空 catch 清零；匿名空态引导（`/review`、首页首访、`/drill`「仅含错题卷」）；`?mode=wrong` deferred 裁决与重置标记防幽灵；`robots.ts` 移除 `/lab`；新增 `manifest.webmanifest`。
- **B6**：`?mode=wrong` 直达曾整卷交卷的试卷时不再与整卷复盘快照双态冲突（干净重做错题，切回精学/模考仍可看原复盘）；`/review` 空记录时导出/打印改为温和中文提示；`/login` 补 `inputMode/autoCapitalize/spellCheck`、`aria-pressed`、`Cmd/Ctrl+Enter` 提交与英文报错中文兜底；新增本台账。
- **B7**：错题重考交卷后自动展开并暖色高亮仍答错题解析卡（阅读+听力），未看解析离场/重考/切题给轻量软提示条（支持「去看解析」「知道了，继续」）；新增本地可选「一句话错因」4 快捷标签与自定义输入（同步展示于 `/review` 并在客户端导出 Markdown 时自动注入）；补齐 B7 单测与版本台账。错题模式底栏在 375/390px 窄屏改为「状态条一行 + 按钮一行」两行布局（状态不再截断、按钮 ≥44px 且等宽分栏、无重叠），并为错题底栏与软提示条留足页面底部 padding（`pb-40` / `pb-64`）。

## 五、相关链接

- 仓库：`https://github.com/suo126/english-learning-web`
- 线上：`https://cet4.suobai.dpdns.org`（备用 `https://cet4-studio.suobai.workers.dev`）
- PR：#53 / #54 / #55 / #56 / #57 / #58 / #59（见上表链接）
