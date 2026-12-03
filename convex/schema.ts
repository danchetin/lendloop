import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import {
  categoryValidator,
  conditionValidator,
  deliveryStatusValidator,
  loanStatusValidator,
  roleValidator,
} from "./lib/validators";

export default defineSchema({
  // One row per Clerk user. Role and trust flag live here, never in the client.
  users: defineTable({
    tokenIdentifier: v.string(),
    name: v.string(),
    email: v.optional(v.string()),
    role: roleValidator,
    trustedLender: v.boolean(),
  }).index("by_token", ["tokenIdentifier"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category: categoryValidator,
    condition: conditionValidator,
    description: v.string(),
  })
    .index("by_owner", ["ownerId"])
    .index("by_category", ["category"]),

  // A borrow request and, once approved, the loan itself.
  loans: defineTable({
    toolId: v.id("tools"),
    lenderId: v.id("users"),
    borrowerId: v.id("users"),
    startDate: v.string(), // YYYY-MM-DD, UTC
    endDate: v.string(),
    status: loanStatusValidator,
    returnedAt: v.optional(v.number()),
  })
    .index("by_tool_status", ["toolId", "status"])
    .index("by_lender", ["lenderId"])
    .index("by_borrower", ["borrowerId"])
    .index("by_status_end", ["status", "endDate"]),

  // Outbox for Convex -> n8n webhooks. A row is written in the same
  // transaction as the loan change, so an event is never lost if the
  // HTTP call fails.
  webhookDeliveries: defineTable({
    eventId: v.string(),
    loanId: v.id("loans"),
    event: v.string(),
    // JSON snapshot taken at enqueue time, so the message still makes sense
    // if the tool is deleted before delivery.
    payload: v.string(),
    status: deliveryStatusValidator,
    attempts: v.number(),
    lastError: v.optional(v.string()),
  })
    .index("by_event_id", ["eventId"])
    .index("by_status", ["status"]),

  // Write-backs from n8n. idempotencyKey is unique, so a retried
  // workflow run updates the same row instead of adding a second one.
  automationEvents: defineTable({
    idempotencyKey: v.string(),
    loanId: v.optional(v.id("loans")),
    kind: v.union(
      v.literal("request_notification"),
      v.literal("overdue_reminder"),
      v.literal("workflow_error"),
    ),
    status: v.union(v.literal("sent"), v.literal("failed")),
    detail: v.optional(v.string()),
  })
    .index("by_key", ["idempotencyKey"])
    .index("by_loan", ["loanId"]),
});
