// HTTP endpoints for n8n. Every request must carry a valid HMAC signature
// (see lib/signing.ts). For GET the signed body is the request path, so a
// signature for one endpoint can't be reused on another.

import { httpRouter } from "convex/server";
import { z } from "zod";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import {
  SIGNATURE_HEADER,
  TIMESTAMP_HEADER,
  requireEnv,
  verifySignature,
} from "./lib/signing";

const http = httpRouter();

const MAX_BODY_BYTES = 16 * 1024;

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

async function readVerified(request: Request): Promise<string | Response> {
  const url = new URL(request.url);
  const body = request.method === "GET" ? url.pathname : await request.text();
  if (body.length > MAX_BODY_BYTES) return json(413, { error: "Body too large" });

  const valid = await verifySignature(
    requireEnv("N8N_WEBHOOK_SECRET"),
    body,
    request.headers.get(TIMESTAMP_HEADER),
    request.headers.get(SIGNATURE_HEADER),
  );
  // Same answer for missing, stale and wrong signatures: don't help an attacker.
  if (!valid) return json(401, { error: "Invalid signature" });
  return body;
}

http.route({
  path: "/automation/overdue-loans",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const verified = await readVerified(request);
    if (verified instanceof Response) return verified;
    const loans = await ctx.runQuery(internal.automation.overdueLoans, {});
    return json(200, { loans });
  }),
});

const eventSchema = z.object({
  idempotencyKey: z.string().min(1).max(200),
  kind: z.enum(["request_notification", "overdue_reminder", "workflow_error"]),
  status: z.enum(["sent", "failed"]),
  loanId: z.string().max(64).optional(),
  detail: z.string().max(2000).optional(),
});

http.route({
  path: "/automation/events",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const verified = await readVerified(request);
    if (verified instanceof Response) return verified;

    let parsed;
    try {
      parsed = eventSchema.safeParse(JSON.parse(verified));
    } catch {
      return json(400, { error: "Body must be JSON" });
    }
    if (!parsed.success) {
      return json(400, { error: "Invalid body", issues: parsed.error.issues });
    }
    const result = await ctx.runMutation(internal.automation.recordEvent, parsed.data);
    if (!result.ok) return json(404, { error: result.error });
    return json(200, result);
  }),
});

export default http;
