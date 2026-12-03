// Demo data for local testing. Internal, so it can only be run with the
// deployment's admin key:  npx convex run dev:seedOverdueLoan
// It creates an approved loan that ended yesterday, which the daily
// overdue-reminder workflow will pick up.

import { internalMutation } from "./_generated/server";
import { todayUtc } from "./lib/dates";

export const seedOverdueLoan = internalMutation({
  args: {},
  handler: async (ctx) => {
    const today = todayUtc();
    const yesterday = todayUtc(Date.now() - 24 * 60 * 60 * 1000);
    const weekAgo = todayUtc(Date.now() - 7 * 24 * 60 * 60 * 1000);

    const lenderId = await ctx.db.insert("users", {
      tokenIdentifier: `seed|lender-${today}-${Math.random()}`,
      name: "Dana Demo",
      email: "dana@example.com",
      role: "user",
      trustedLender: true,
    });
    const borrowerId = await ctx.db.insert("users", {
      tokenIdentifier: `seed|borrower-${today}-${Math.random()}`,
      name: "Sam Sample",
      email: "sam@example.com",
      role: "user",
      trustedLender: false,
    });
    const toolId = await ctx.db.insert("tools", {
      ownerId: lenderId,
      name: "Camping tent (4 person)",
      category: "camping",
      condition: "good",
      description: "Seed data for the overdue reminder workflow.",
    });
    const loanId = await ctx.db.insert("loans", {
      toolId,
      lenderId,
      borrowerId,
      startDate: weekAgo,
      endDate: yesterday,
      status: "approved",
    });
    return { loanId };
  },
});
