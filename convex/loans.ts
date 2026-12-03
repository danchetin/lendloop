import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { firstName, getCurrentUser, requireUser } from "./lib/auth";
import { daysBetween, isValidDate, rangesOverlap, todayUtc } from "./lib/dates";
import { LIMITS } from "./lib/validators";
import { enqueueLoanEvent } from "./webhooks";

async function hasApprovedOverlap(
  ctx: QueryCtx,
  toolId: Id<"tools">,
  startDate: string,
  endDate: string,
  excludeLoanId?: Id<"loans">,
) {
  const approved = await ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) =>
      q.eq("toolId", toolId).eq("status", "approved"),
    )
    .collect();
  return approved.some(
    (l) =>
      l._id !== excludeLoanId &&
      rangesOverlap(startDate, endDate, l.startDate, l.endDate),
  );
}

/** Last few n8n write-backs for a loan, for the "Reminder sent 2 days ago" line. */
async function recentActivity(ctx: QueryCtx, loanId: Id<"loans">) {
  const events = await ctx.db
    .query("automationEvents")
    .withIndex("by_loan", (q) => q.eq("loanId", loanId))
    .order("desc")
    .take(3);
  return events.map((e) => ({
    kind: e.kind,
    status: e.status,
    at: e._creationTime,
  }));
}

async function present(ctx: QueryCtx, loan: Doc<"loans">, viewer: "lender" | "borrower") {
  const tool = await ctx.db.get(loan.toolId);
  const other = await ctx.db.get(viewer === "lender" ? loan.borrowerId : loan.lenderId);
  const today = todayUtc();
  return {
    _id: loan._id,
    _creationTime: loan._creationTime,
    toolName: tool?.name ?? "Removed listing",
    toolCategory: tool?.category,
    startDate: loan.startDate,
    endDate: loan.endDate,
    status: loan.status,
    overdue: loan.status === "approved" && loan.endDate < today,
    otherPartyFirstName: other ? firstName(other.name) : "Unknown",
    otherPartyTrusted: other?.trustedLender ?? false,
    activity: await recentActivity(ctx, loan._id),
  };
}

export const request = mutation({
  args: {
    toolId: v.id("tools"),
    startDate: v.string(),
    endDate: v.string(),
  },
  handler: async (ctx, { toolId, startDate, endDate }) => {
    const user = await requireUser(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool) throw new ConvexError("This tool is no longer listed.");
    if (tool.ownerId === user._id) {
      throw new ConvexError("You can't borrow your own tool.");
    }

    if (!isValidDate(startDate) || !isValidDate(endDate)) {
      throw new ConvexError("Dates must be valid YYYY-MM-DD dates.");
    }
    const today = todayUtc();
    if (startDate < today) throw new ConvexError("Start date is in the past.");
    if (endDate < startDate) {
      throw new ConvexError("End date must be on or after the start date.");
    }
    if (daysBetween(startDate, endDate) + 1 > LIMITS.maxLoanDays) {
      throw new ConvexError(`Loans can last at most ${LIMITS.maxLoanDays} days.`);
    }
    if (daysBetween(today, startDate) > LIMITS.maxAdvanceDays) {
      throw new ConvexError(
        `You can book at most ${LIMITS.maxAdvanceDays} days ahead.`,
      );
    }

    if (await hasApprovedOverlap(ctx, toolId, startDate, endDate)) {
      throw new ConvexError("The tool is already lent out for those dates.");
    }

    // One open request per borrower per tool keeps the lender's inbox sane.
    const open = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) =>
        q.eq("toolId", toolId).eq("status", "requested"),
      )
      .collect();
    if (open.some((l) => l.borrowerId === user._id)) {
      throw new ConvexError("You already have an open request for this tool.");
    }

    const loanId = await ctx.db.insert("loans", {
      toolId,
      lenderId: tool.ownerId,
      borrowerId: user._id,
      startDate,
      endDate,
      status: "requested",
    });
    await enqueueLoanEvent(ctx, loanId, "loan.requested");
    return loanId;
  },
});

export const approve = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const user = await requireUser(ctx);
    const loan = await ctx.db.get(loanId);
    if (!loan || loan.lenderId !== user._id) {
      throw new ConvexError("You can only answer requests for your own tools.");
    }
    if (loan.status !== "requested") {
      throw new ConvexError(`This request is already ${loan.status}.`);
    }
    if (loan.endDate < todayUtc()) {
      throw new ConvexError("These dates have already passed.");
    }
    if (await hasApprovedOverlap(ctx, loan.toolId, loan.startDate, loan.endDate, loanId)) {
      throw new ConvexError("You already approved another loan for these dates.");
    }
    await ctx.db.patch(loanId, { status: "approved" });
    await enqueueLoanEvent(ctx, loanId, "loan.approved");
  },
});

export const decline = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const user = await requireUser(ctx);
    const loan = await ctx.db.get(loanId);
    if (!loan || loan.lenderId !== user._id) {
      throw new ConvexError("You can only answer requests for your own tools.");
    }
    if (loan.status !== "requested") {
      throw new ConvexError(`This request is already ${loan.status}.`);
    }
    await ctx.db.patch(loanId, { status: "declined" });
    await enqueueLoanEvent(ctx, loanId, "loan.declined");
  },
});

/** Borrower withdraws a request that hasn't been answered yet. */
export const cancel = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const user = await requireUser(ctx);
    const loan = await ctx.db.get(loanId);
    if (!loan || loan.borrowerId !== user._id) {
      throw new ConvexError("You can only cancel your own requests.");
    }
    if (loan.status !== "requested") {
      throw new ConvexError(`This request is already ${loan.status}.`);
    }
    await ctx.db.patch(loanId, { status: "cancelled" });
    await enqueueLoanEvent(ctx, loanId, "loan.cancelled", "lender");
  },
});

/** The lender confirms the tool came back. Admins can do it too. */
export const markReturned = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const user = await requireUser(ctx);
    const loan = await ctx.db.get(loanId);
    if (!loan || (loan.lenderId !== user._id && user.role !== "admin")) {
      throw new ConvexError("Only the lender can mark a loan as returned.");
    }
    if (loan.status !== "approved") {
      throw new ConvexError("Only approved loans can be marked returned.");
    }
    await ctx.db.patch(loanId, { status: "returned", returnedAt: Date.now() });
    await enqueueLoanEvent(ctx, loanId, "loan.returned");
  },
});

/** Requests I made as a borrower. */
export const myRequests = query({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (!user) return [];
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", user._id))
      .order("desc")
      .take(100);
    return await Promise.all(loans.map((l) => present(ctx, l, "borrower")));
  },
});

/** Requests and loans on my tools. */
export const incoming = query({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (!user) return [];
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_lender", (q) => q.eq("lenderId", user._id))
      .order("desc")
      .take(100);
    return await Promise.all(loans.map((l) => present(ctx, l, "lender")));
  },
});
