# P1 安全加固（与 #13–#16 同一个 PR，作为第 5 个独立 commit）

建议 commit 消息：`fix(security): close cross-user leaks and P1 hardening`

完成 #13–#16 四个 commit 之后再做这一条，然后统一跑 `pnpm typecheck && pnpm build`、推分支、开 PR。

## S1 跨用户数据泄漏（最重要）

`src/app/api/papers/route.ts` 目前 `db.select().from(attempts)` 与 `db.select().from(wrongQuestions)` 都没有用户过滤——任何访客都能看到全站所有用户的作答次数、最高分、最近一次成绩与未解决错题数。

要求：照 `src/app/api/me/overview/route.ts` 的写法改用身份解析：

```ts
const identity = await resolveIdentity(req);
```

两条查询分别加 `where(eq(attempts.userId, identity.userId))`、`where(eq(wrongQuestions.userId, identity.userId))`（参考 `src/app/api/stats/route.ts`），响应体结构与现有字段名保持不变（`stats.attemptCount / bestScore / unresolvedWrong / latestAttempt`），只把数据范围收到当前身份；用 `applySessionCookies(...)` 包住 `NextResponse.json(...)`，保留 `export const dynamic = "force-dynamic"`。GET 处理函数签名改为 `GET(req: Request)`。

## S2 生产环境密钥

`src/lib/auth/secret.ts`：删掉 `TURSO_AUTH_TOKEN` 与硬编码字符串作为生产回落。

- `NODE_ENV === "production"` 且 `AUTH_SECRET` 为空/空白 → `throw new Error("AUTH_SECRET must be set in production")`；
- 非生产环境（dev / test / 脚本）：`AUTH_SECRET` 为空时返回一个固定的 dev 常量即可，本地与 `scripts/check-auth-merge.ts` 继续可跑。

不要在模块顶层调用 `getAuthSecret()`，保持请求期调用，避免 `next build` 阶段抛错。

## S3 限流 IP 取值

`src/lib/http/rate-limit.ts` 的 `extractClientIp`：

- 优先 `x-real-ip`；
- 否则取 `x-forwarded-for` 的**最后一段**非空值（最近的可信代理追加的那一段），不再取第一段；
- 去掉端口与 IPv6 方括号；取不到 → `"unknown"`；
- 保持函数签名与调用方不变。

## S4 returnTo 开放重定向

`src/components/auth/AuthForm.tsx` 的 `resolveSafeReturnTo`：含有反斜杠 `\` 的入参直接返回 `/`（`/\evil.com` 会被浏览器当作 `//evil.com` 跳到外站）。保留现有 `startsWith("/") && !startsWith("//")` 判断。

## S5 解析笔记按用户隔离

`src/components/practice/AnswerReviewPanel.tsx`：`getNoteStorageKey` 增加 `userId` 维度，键改为

```
cet4-review-note:${userId ?? "anon"}:${paperId}:${contentHash || "default"}:${questionId}
```

`AnswerReviewPanelProps` 增加可选 `userId?: string`；在 `TokenReader.tsx` 与 `ListeningPlayer.tsx` 的 4 处 `<AnswerReviewPanel ...>` 调用点把当前 userId 传下去（拿不到就顺着现有 props 链新增一层传入）。旧键 `cet4-review-note:${paperId}:...` 的兼容读取与迁移可做可不做；不做就在 PR 正文注明「旧笔记不迁移」。

## 验证与 PR 正文补充

- `pnpm typecheck && pnpm build` 全绿；
- PR 正文加一节「P1 安全加固」，逐条写改动文件与理由；
- PR 正文加一行部署提醒：**生产环境必须设置 `AUTH_SECRET`，否则会话相关接口会 500**。
