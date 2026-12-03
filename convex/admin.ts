import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { getCurrentUser, requireAdmin } from "./lib/auth";
import { todayUtc } from "./lib/dates";

/** Every query here returns [] for non-admins instead of throwing, so the UI can render. */
async function isAdmin(ctx: Parameters<typeof getCurrentUser>[0]) {
  const user = await getCurrentUser(ctx);
  return user?.role === "admin";
}

export const allLoans = query({
  args: {},
  handler: async (ctx) => {
    if (!(await isAdmin(ctx))) return [];
    const today = todayUtc();
    const loans = await ctx.db.query("loans").order("desc").take(200);
    return await Promise.all(
      loans.map(async (loan) => {
        const [tool, lender, borrower] = await Promise.all([
          ctx.db.get(loan.toolId),
          ctx.db.get(loan.lenderId),
          ctx.db.get(loan.borrowerId),
        ]);
        return {
          _id: loan._id,
          toolName: tool?.name ?? "Removed listing",
          lenderName: lender?.name ?? "Unknown",
          borrowerName: borrower?.name ?? "Unknown",
          startDate: loan.startDate,
          endDate: loan.endDate,
          status: loan.status,
          overdue: loan.status === "approved" && loan.endDate < today,
        };
      }),
    );
  },
});

export const users = query({
  args: {},
  handler: async (ctx) => {
    if (!(await isAdmin(ctx))) return [];
    const users = await ctx.db.query("users").take(500);
    return users.map((u) => ({
      _id: u._id,
      name: u.name,
      role: u.role,
      trustedLender: u.trustedLender,
    }));
  },
});

export const setTrustedLender = mutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  handler: async (ctx, { userId, trusted }) => {
    await requireAdmin(ctx);
    const target = await ctx.db.get(userId);
    if (!target) throw new ConvexError("User not found.");
    await ctx.db.patch(userId, { trustedLender: trusted });
  },
});

/** Integration health: webhooks that haven't gone through and n8n runs that failed. */
export const integrationHealth = query({
  args: {},
  handler: async (ctx) => {
    if (!(await isAdmin(ctx))) return null;
    const [failed, pending, recentEvents] = await Promise.all([
      ctx.db
        .query("webhookDeliveries")
        .withIndex("by_status", (q) => q.eq("status", "failed"))
        .order("desc")
        .take(50),
      ctx.db
        .query("webhookDeliveries")
        .withIndex("by_status", (q) => q.eq("status", "pending"))
        .order("desc")
        .take(50),
      ctx.db.query("automationEvents").order("desc").take(100),
    ]);
    const strip = (d: (typeof failed)[number]) => ({
      _id: d._id,
      _creationTime: d._creationTime,
      event: d.event,
      attempts: d.attempts,
      lastError: d.lastError,
    });
    return {
      failedDeliveries: failed.map(strip),
      pendingDeliveries: pending.map(strip),
      automationFailures: recentEvents
        .filter((e) => e.status === "failed")
        .slice(0, 20)
        .map((e) => ({
          _id: e._id,
          _creationTime: e._creationTime,
          kind: e.kind,
          detail: e.detail,
        })),
    };
  },
});
