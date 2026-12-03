import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { canManageTool, firstName, getCurrentUser, requireUser } from "./lib/auth";
import { todayUtc } from "./lib/dates";
import {
  LIMITS,
  categoryValidator,
  conditionValidator,
} from "./lib/validators";
import { enqueueLoanEvent } from "./webhooks";

type Availability = "available" | "on_loan";

async function availabilityOf(
  ctx: QueryCtx,
  toolId: Id<"tools">,
  today: string,
): Promise<{ availability: Availability; nextBookedFrom?: string }> {
  const approved = await ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) =>
      q.eq("toolId", toolId).eq("status", "approved"),
    )
    .collect();
  // An approved loan that has started and not been marked returned means the
  // tool is out, including overdue loans past their end date.
  if (approved.some((l) => l.startDate <= today)) {
    return { availability: "on_loan" };
  }
  const upcoming = approved.map((l) => l.startDate).sort()[0];
  return { availability: "available", nextBookedFrom: upcoming };
}

function cleanText(value: string, max: number, field: string, required = true) {
  const trimmed = value.trim();
  if (required && trimmed.length === 0) {
    throw new ConvexError(`${field} is required.`);
  }
  if (trimmed.length > max) {
    throw new ConvexError(`${field} must be at most ${max} characters.`);
  }
  return trimmed;
}

/**
 * Public page. No auth. Returns only name and category of tools that are
 * available right now. No ids, owners or descriptions leave the backend.
 */
export const listPublic = query({
  args: {},
  handler: async (ctx) => {
    const today = todayUtc();
    const tools = await ctx.db.query("tools").order("desc").take(200);
    const result: { name: string; category: Doc<"tools">["category"] }[] = [];
    for (const tool of tools) {
      const { availability } = await availabilityOf(ctx, tool._id, today);
      if (availability === "available") {
        result.push({ name: tool.name, category: tool.category });
      }
    }
    return result;
  },
});

/** Signed-in catalogue with availability, filterable by category. */
export const list = query({
  args: { category: v.optional(categoryValidator) },
  handler: async (ctx, { category }) => {
    const user = await getCurrentUser(ctx);
    if (!user) return [];
    const today = todayUtc();

    const tools = category
      ? await ctx.db
          .query("tools")
          .withIndex("by_category", (q) => q.eq("category", category))
          .order("desc")
          .take(200)
      : await ctx.db.query("tools").order("desc").take(200);

    return await Promise.all(
      tools.map(async (tool) => {
        const owner = await ctx.db.get(tool.ownerId);
        return {
          _id: tool._id,
          name: tool.name,
          category: tool.category,
          condition: tool.condition,
          description: tool.description,
          isMine: tool.ownerId === user._id,
          // Borrowers see a first name and the trust badge, not contact data.
          ownerFirstName: owner ? firstName(owner.name) : "Unknown",
          ownerTrusted: owner?.trustedLender ?? false,
          ...(await availabilityOf(ctx, tool._id, today)),
        };
      }),
    );
  },
});

export const mine = query({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (!user) return [];
    const today = todayUtc();
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", user._id))
      .order("desc")
      .collect();
    return await Promise.all(
      tools.map(async (tool) => ({
        ...tool,
        ...(await availabilityOf(ctx, tool._id, today)),
      })),
    );
  },
});

const toolFields = {
  name: v.string(),
  category: categoryValidator,
  condition: conditionValidator,
  description: v.string(),
};

export const create = mutation({
  args: toolFields,
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    return await ctx.db.insert("tools", {
      ownerId: user._id,
      name: cleanText(args.name, LIMITS.nameMax, "Name"),
      category: args.category,
      condition: args.condition,
      description: cleanText(
        args.description,
        LIMITS.descriptionMax,
        "Description",
        false,
      ),
    });
  },
});

export const update = mutation({
  args: { toolId: v.id("tools"), ...toolFields },
  handler: async (ctx, { toolId, ...args }) => {
    const user = await requireUser(ctx);
    const tool = await ctx.db.get(toolId);
    // Editing is owner-only. Admins moderate by removing, not rewriting.
    if (!tool || tool.ownerId !== user._id) {
      throw new ConvexError("You can only edit your own listings.");
    }
    await ctx.db.patch(toolId, {
      name: cleanText(args.name, LIMITS.nameMax, "Name"),
      category: args.category,
      condition: args.condition,
      description: cleanText(
        args.description,
        LIMITS.descriptionMax,
        "Description",
        false,
      ),
    });
  },
});

/**
 * Owners can delete their own listing when it isn't lent out.
 * Admins can remove any listing; open requests and loans on it are
 * cancelled and both sides get notified through the usual webhook.
 */
export const remove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    const user = await requireUser(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool || !canManageTool(user, tool)) {
      throw new ConvexError("You can only remove your own listings.");
    }

    const approved = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) =>
        q.eq("toolId", toolId).eq("status", "approved"),
      )
      .collect();
    if (approved.length > 0 && user.role !== "admin") {
      throw new ConvexError(
        "This tool has an approved loan. Mark it returned before deleting.",
      );
    }

    const requested = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) =>
        q.eq("toolId", toolId).eq("status", "requested"),
      )
      .collect();
    for (const loan of [...approved, ...requested]) {
      await ctx.db.patch(loan._id, { status: "cancelled" });
      await enqueueLoanEvent(ctx, loan._id, "loan.cancelled");
    }
    await ctx.db.delete(toolId);
  },
});
