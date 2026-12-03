// Convex -> n8n "request notification" webhook, built as an outbox.
//
// 1. A loan mutation calls enqueueLoanEvent() inside its own transaction.
//    That writes a webhookDeliveries row and schedules deliver().
// 2. deliver() signs the stored payload with HMAC and POSTs it to n8n.
// 3. Non-2xx or network errors are retried with exponential backoff.
//    After MAX_ATTEMPTS the row is marked failed and shows up on the admin
//    page, where it can be retried by hand. Nothing fails silently.
//
// n8n receives X-LendLoop-Event-Id and can use it to drop duplicates if a
// retry arrives after a slow success.

import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  type MutationCtx,
} from "./_generated/server";
import { firstName, requireAdmin } from "./lib/auth";
import { requireEnv, signPayload } from "./lib/signing";

const MAX_ATTEMPTS = 5;
const BASE_DELAY_MS = 30_000;
const TIMEOUT_MS = 10_000;

export type LoanEvent =
  | "loan.requested"
  | "loan.approved"
  | "loan.declined"
  | "loan.cancelled"
  | "loan.returned";

/** Who should hear about each event. */
const RECIPIENT: Record<LoanEvent, "lender" | "borrower"> = {
  "loan.requested": "lender",
  "loan.approved": "borrower",
  "loan.declined": "borrower",
  "loan.cancelled": "borrower",
  "loan.returned": "borrower",
};

export async function enqueueLoanEvent(
  ctx: MutationCtx,
  loanId: Id<"loans">,
  event: LoanEvent,
  recipientOverride?: "lender" | "borrower",
) {
  const loan = await ctx.db.get(loanId);
  if (!loan) return;
  const tool = await ctx.db.get(loan.toolId);
  const who = recipientOverride ?? RECIPIENT[event];
  const recipient = await ctx.db.get(
    who === "lender" ? loan.lenderId : loan.borrowerId,
  );
  if (!recipient) return;

  const eventId = crypto.randomUUID();
  // Data minimization: n8n gets exactly what it needs to send one message.
  // No user ids, no Clerk ids, no descriptions, no other party's email.
  const payload = {
    eventId,
    event,
    occurredAt: new Date().toISOString(),
    loan: {
      id: loan._id,
      status: loan.status,
      startDate: loan.startDate,
      endDate: loan.endDate,
    },
    tool: { name: tool?.name ?? "a removed listing" },
    recipient: {
      role: who,
      firstName: firstName(recipient.name),
      email: recipient.email ?? null,
    },
  };

  const deliveryId = await ctx.db.insert("webhookDeliveries", {
    eventId,
    loanId,
    event,
    payload: JSON.stringify(payload),
    status: "pending",
    attempts: 0,
  });
  await ctx.scheduler.runAfter(0, internal.webhooks.deliver, { deliveryId });
}

export const getDelivery = internalQuery({
  args: { deliveryId: v.id("webhookDeliveries") },
  handler: (ctx, { deliveryId }) => ctx.db.get(deliveryId),
});

export const recordAttempt = internalMutation({
  args: {
    deliveryId: v.id("webhookDeliveries"),
    ok: v.boolean(),
    error: v.optional(v.string()),
  },
  handler: async (ctx, { deliveryId, ok, error }) => {
    const row = await ctx.db.get(deliveryId);
    if (!row || row.status !== "pending") return;
    const attempts = row.attempts + 1;
    if (ok) {
      await ctx.db.patch(deliveryId, {
        status: "delivered",
        attempts,
        lastError: undefined,
      });
      return;
    }
    if (attempts >= MAX_ATTEMPTS) {
      await ctx.db.patch(deliveryId, { status: "failed", attempts, lastError: error });
      console.error(`Webhook ${row.eventId} failed after ${attempts} attempts: ${error}`);
      return;
    }
    await ctx.db.patch(deliveryId, { attempts, lastError: error });
    const delay = BASE_DELAY_MS * 2 ** (attempts - 1);
    await ctx.scheduler.runAfter(delay, internal.webhooks.deliver, { deliveryId });
  },
});

export const deliver = internalAction({
  args: { deliveryId: v.id("webhookDeliveries") },
  handler: async (ctx, { deliveryId }) => {
    const row = await ctx.runQuery(internal.webhooks.getDelivery, { deliveryId });
    if (!row || row.status !== "pending") return;

    let ok = false;
    let error: string | undefined;
    try {
      const url = requireEnv("N8N_REQUEST_WEBHOOK_URL");
      const secret = requireEnv("N8N_WEBHOOK_SECRET");
      const headers = await signPayload(secret, row.payload);
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-LendLoop-Event-Id": row.eventId,
          ...headers,
        },
        body: row.payload,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      ok = res.ok;
      if (!ok) error = `HTTP ${res.status}`;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    await ctx.runMutation(internal.webhooks.recordAttempt, { deliveryId, ok, error });
  },
});

/** Admin: put a failed delivery back in the queue. */
export const retry = mutation({
  args: { deliveryId: v.id("webhookDeliveries") },
  handler: async (ctx, { deliveryId }) => {
    await requireAdmin(ctx);
    const row = await ctx.db.get(deliveryId);
    if (!row || row.status !== "failed") {
      throw new ConvexError("Only failed deliveries can be retried.");
    }
    await ctx.db.patch(deliveryId, { status: "pending", attempts: 0, lastError: undefined });
    await ctx.scheduler.runAfter(0, internal.webhooks.deliver, { deliveryId });
  },
});
