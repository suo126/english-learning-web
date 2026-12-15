import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { applySessionCookies, resolveIdentity } from "@/lib/auth/session";
import { ensureDbReady } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { apiErrorResponse, verifySameOrigin } from "@/lib/http/origin";

export const dynamic = "force-dynamic";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidCalendarDate(dateStr: string): boolean {
  if (!DATE_RE.test(dateStr)) return false;
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

const PatchProfileSchema = z.object({
  targetExamDate: z
    .union([
      z.null(),
      z
        .string()
        .trim()
        .refine(
          (val) => val === "" || isValidCalendarDate(val),
          "日期格式须为 YYYY-MM-DD"
        ),
    ])
    .optional(),
});

export async function PATCH(req: Request) {
  const originError = verifySameOrigin(req);
  if (originError) return originError;

  const identity = await resolveIdentity(req);
  const body = await req.json().catch(() => null);
  const parsed = PatchProfileSchema.safeParse(body);
  if (!parsed.success) {
    return applySessionCookies(
      apiErrorResponse(400, "INVALID_INPUT", "个人备考配置格式不正确"),
      identity
    );
  }

  const db = await ensureDbReady();
  const now = new Date().toISOString();
  const updates: Partial<typeof users.$inferInsert> = { updatedAt: now };

  if (parsed.data.targetExamDate !== undefined) {
    updates.targetExamDate =
      parsed.data.targetExamDate && parsed.data.targetExamDate.length > 0
        ? parsed.data.targetExamDate
        : null;
  }

  await db.update(users).set(updates).where(eq(users.id, identity.userId));

  const rows = await db
    .select({
      targetExamDate: users.targetExamDate,
      displayName: users.displayName,
    })
    .from(users)
    .where(eq(users.id, identity.userId))
    .limit(1);

  return applySessionCookies(
    NextResponse.json(
      {
        profile: {
          targetExamDate: rows[0]?.targetExamDate ?? null,
          displayName: rows[0]?.displayName ?? null,
        },
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    ),
    identity
  );
}
