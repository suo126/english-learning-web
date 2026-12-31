# Cloudflare Workers 部署

线上地址：<https://cet4.suobai.dpdns.org>（Workers 默认域：<https://cet4-studio.suobai.workers.dev>）

## 架构

| 组件 | 用途 |
| --- | --- |
| Cloudflare Workers（`cet4-studio`，`@opennextjs/cloudflare`） | 跑 Next.js 15 应用，`nodejs_compat` |
| Workers 静态资源 | `_next/static` + 构建期预渲染的 38 个 `/practice/<id>` 页面（`cdn-cgi/_next_cache`，只读缓存） |
| R2 桶 `cet4-content`（绑定 `CONTENT`，私有） | 运行时读取的 `papers/<id>/paper.json`、`reviews/<id>.json` |
| R2 桶 `cet4-audio` + 自定义域 `audio.suobai.dpdns.org` | 听力音频（`AUDIO_BASE_URL`） |
| Turso（新加坡） | 用户、作答、错题、生词 |

Worker 包体约 5.9 MB / gzip 约 1.17 MB，在免费版 3 MB 限制内。题目 JSON 有 7.7 MB，gzip 也有 3.85 MB，塞进 Worker 会超限，所以运行时统一从 R2 的 `CONTENT` 桶读（`src/lib/content/store.ts`），本地开发/脚本仍读磁盘。

## 首次配置（已完成，换账号时参考）

```bash
# Secrets（生产环境）
wrangler secret put TURSO_DATABASE_URL
wrangler secret put TURSO_AUTH_TOKEN
wrangler secret put AUTH_SECRET          # openssl rand -base64 32
# 可选：服务端错误监控（不设则完全禁用、零网络请求）
wrangler secret put SENTRY_DSN
```

`wrangler.jsonc` 里已写入 `AUDIO_ENABLED=true`、`AUDIO_BASE_URL=https://audio.suobai.dpdns.org` 与 `CONTENT` 桶绑定。

### 服务端错误监控（可选）

- Worker 入口为根目录 `worker.mjs`，使用 `@sentry/cloudflare` 的 `withSentry` 包住 `.open-next/worker.js`，仅上报未处理异常与 HTTP 5xx（`tracesSampleRate: 0`，无 Replay、无 Tracing）。
- `SENTRY_DSN` 为可选 Worker Secret（`wrangler secret put SENTRY_DSN`）。**未设置时完全禁用、零网络请求**；服务端只读取 `SENTRY_DSN`，不读取 `NEXT_PUBLIC_SENTRY_DSN`，也无内置默认 DSN。
- 如需启用：在 Cloudflare 控制台或通过 `wrangler secret put SENTRY_DSN` 配置同名 Secret 即可，无需改动代码。

## 每次发版

```bash
pnpm install
pnpm upload:content        # 题库/精析有变动时：把 content/** 同步到 R2 cet4-content
pnpm build:cf              # next build + opennextjs-cloudflare build
pnpm deploy:cf             # 用 opennextjs-cloudflare deploy（会顺带把预渲染缓存写进静态资源）
```

> 必须用 `opennextjs-cloudflare deploy` 而不是裸 `wrangler deploy`：前者会把 `.open-next/cache` 写进 Workers 静态资源，否则 `/practice/<id>` 会 404。

上传内容需要 R2 的 S3 凭证（`R2_ACCOUNT_ID` / `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY`），见 Cloudflare 控制台 R2 → Manage R2 API Tokens。

## 音频

听力音频不在仓库里。用 `scripts/upload-audio.ts`（或任意 S3 客户端）把 25 份 M4A 传到 `cet4-audio` 桶，键名与 `content/audio-manifest.json` 里的 `key` 一致（如 `cet4/<paperId>/audio.m4a`），然后重新发版让新清单生效。

## 本地预览 Worker

```bash
pnpm preview:cf     # opennextjs-cloudflare preview（本地 miniflare + 远程绑定）
```
