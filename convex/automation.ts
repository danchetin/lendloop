// Internal functions behind the HTTP endpoints that n8n calls.
// They're internal, so the only way in from outside is through http.ts,
// which checks the HMAC signature first.

import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import { firstName } from "./lib/auth";
import { daysBetween, todayUtc } from "./lib/dates";

export function overdueReminderKey(loanId: string, day: string) {
  return `overdue:${loanId}:${day}`;
}

/**
 * Approved loans past their end date that haven't had a reminder sent today.
 * Skipping already-reminded loans makes a re-run of the daily workflow safe.
 */
export const overdueLoans = internalQuery({
  args: {},
  handler: async (ctx) => {
    const today = todayUtc();
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_status_end", (q) =>
        q.eq("status", "approved").lt("endDate", today),
      )
      .take(500);

    const result = [];
    for (const loan of loans) {
      const reminderKey = overdueReminderKey(loan._id, today);
      const already = await ctx.db
        .query("automationEvents")
        .withIndex("by_key", (q) => q.eq("idempotencyKey", reminderKey))
        .unique();
      if (already?.status === "sent") continue;

      const [tool, borrower] = await Promise.all([
        ctx.db.get(loan.toolId),
        ctx.db.get(loan.borrowerId),
      ]);
      if (!borrower) continue;
      result.push({
        loanId: loan._id,
        reminderKey,
        toolName: tool?.name ?? "a removed listing",
        dueDate: loan.endDate,
        daysOverdue: daysBetween(loan.endDate, today),
        borrower: {
          firstName: firstName(borrower.name),
          email: borrower.email ?? null,
        },
      });
    }
    return result;
  },
});

/**
 * Idempotent write-back. The same idempotencyKey always maps to one row.
 * A "sent" row is never downgraded to "failed" by a late retry.
 */
export const recordEvent = internalMutation({
  args: {
    idempotencyKey: v.string(),
    kind: v.union(
      v.literal("request_notification"),
      v.literal("overdue_reminder"),
      v.literal("workflow_error"),
    ),
    status: v.union(v.literal("sent"), v.literal("failed")),
    loanId: v.optional(v.string()),
    detail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const loanId = args.loanId
      ? (ctx.db.normalizeId("loans", args.loanId) ?? undefined)
      : undefined;
    if (args.loanId && !loanId) {
      return { ok: false as const, error: "Unknown loanId" };
    }
    const detail = args.detail?.slice(0, 500);

    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_key", (q) => q.eq("idempotencyKey", args.idempotencyKey))
      .unique();

    if (existing) {
      if (existing.status === "failed" && args.status === "sent") {
        await ctx.db.patch(existing._id, { status: "sent", detail });
      }
      return { ok: true as const, duplicate: true };
    }

    await ctx.db.insert("automationEvents", {
      idempotencyKey: args.idempotencyKey,
      kind: args.kind,
      status: args.status,
      loanId,
      detail,
    });
    return { ok: true as const, duplicate: false };
  },
});
