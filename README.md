# LendLoop

Borrow what you need. Lend what you don't.

A neighborhood tool-lending board. Neighbors list tools, request to borrow
them for a date range, and approve, decline or close out loans. n8n handles
notifications and daily overdue reminders.

Stack: Next.js 15 (App Router), Clerk, Convex, n8n, TypeScript.

## Contents

- [Local setup](#local-setup)
- [Environment variables](#environment-variables)
- [Architecture](#architecture)
- [Roles and access control](#roles-and-access-control)
- [n8n integration](#n8n-integration)
- [Security and data minimization](#security-and-data-minimization)
- [Testing it by hand](#testing-it-by-hand)
- [What I'd change for production](#what-id-change-for-production)

## Local setup

You need Node 20+, Docker, a free Clerk account and a free Convex account.

```bash
npm install
```

**1. Clerk.** Create an application. In the Clerk dashboard open
Integrations → Convex and activate it. Copy the publishable key, the secret
key and the Frontend API URL (the issuer domain).

Clerk's default session token carries no email or name, and LendLoop needs
both (the admin role is granted by verified email, and notifications greet
people by first name). Open Sessions → Customize session token and add:

```json
{
  "email": "{{user.primary_email_address}}",
  "email_verified": "{{user.email_verified}}",
  "name": "{{user.full_name}}",
  "given_name": "{{user.first_name}}"
}
```

Convex reads these standard claims into `ctx.auth.getUserIdentity()`.

**2. Convex.**

```bash
npx convex dev          # creates the deployment and writes .env.local
```

In another terminal, set the deployment variables:

```bash
npx convex env set CLERK_JWT_ISSUER_DOMAIN https://<your-app>.clerk.accounts.dev
npx convex env set N8N_WEBHOOK_SECRET "$(openssl rand -hex 32)"
npx convex env set N8N_REQUEST_WEBHOOK_URL http://localhost:5678/webhook/lendloop/loan-event
npx convex env set ADMIN_EMAILS you@example.com
```

**3. Next.js.** Add the Clerk keys to `.env.local` (see `.env.example`):

```bash
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_...
CLERK_SECRET_KEY=sk_test_...
```

```bash
npm run dev             # http://localhost:3000
```

**4. n8n.**

```bash
cp .env.n8n.example .env.n8n
# Set LENDLOOP_WEBHOOK_SECRET to the same value as N8N_WEBHOOK_SECRET above.
# Set CONVEX_SITE_URL to your deployment's .convex.site URL.
docker compose up -d
docker compose exec n8n n8n import:workflow --separate --input=/workflows
docker compose exec n8n n8n publish:workflow --id=LendLoopNotify01
docker compose exec n8n n8n publish:workflow --id=LendLoopOverdue1
docker compose exec n8n n8n publish:workflow --id=LendLoopErrHndlr
docker compose restart n8n
```

The n8n editor is at http://localhost:5678.

Convex Cloud can't reach `localhost`, so for a cloud deployment expose n8n
with a tunnel (`cloudflared tunnel --url http://localhost:5678` or ngrok) and
use that URL in `N8N_REQUEST_WEBHOOK_URL`. A local Convex backend
(`npx convex dev --local`) reaches `localhost:5678` directly; in that case set
`CONVEX_SITE_URL=http://host.docker.internal:3211` in `.env.n8n`.

## Environment variables

| Where | Variable | Purpose |
|---|---|---|
| `.env.local` | `NEXT_PUBLIC_CONVEX_URL` | Convex client URL, written by `npx convex dev` |
| `.env.local` | `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | Clerk keys |
| Convex | `CLERK_JWT_ISSUER_DOMAIN` | Clerk issuer, used to verify JWTs |
| Convex | `N8N_WEBHOOK_SECRET` | Shared HMAC secret with n8n |
| Convex | `N8N_REQUEST_WEBHOOK_URL` | n8n webhook for loan events |
| Convex | `ADMIN_EMAILS` | Comma-separated verified emails that become admins |
| `.env.n8n` | `LENDLOOP_WEBHOOK_SECRET` | Same value as `N8N_WEBHOOK_SECRET` |
| `.env.n8n` | `CONVEX_SITE_URL` | Convex HTTP actions URL (`.convex.site`) |
| `.env.n8n` | `N8N_ENCRYPTION_KEY` | Encrypts n8n's stored credentials |

None of these are committed. `.env*` is git-ignored except the two examples.

## Architecture

```
 Browser (Next.js + Clerk)
      │  Clerk JWT on every Convex call
      ▼
 Convex ─────────────── queries / mutations (all RBAC lives here)
   │  ▲
   │  │  signed POST /automation/events      (write-backs)
   │  │  signed GET  /automation/overdue-loans
   │  │
   │  n8n ── Request notification workflow
   │       ── Overdue reminders workflow (daily 09:00 UTC)
   │       ── Error handler workflow
   │  ▲
   └──┘  signed POST /webhook/lendloop/loan-event   (outbox → n8n)
```

```
convex/
  schema.ts        users, tools, loans, webhookDeliveries (outbox), automationEvents
  lib/auth.ts      requireUser / requireAdmin / ownership helpers
  lib/signing.ts   HMAC sign + verify, constant-time compare, replay window
  tools.ts         public list, catalogue, create / edit / delete
  loans.ts         request, approve, decline, cancel, mark returned
  admin.ts         all loans, members, trusted lender, integration health
  webhooks.ts      outbox delivery to n8n with retries
  automation.ts    internal functions behind the n8n endpoints
  http.ts          the two signed HTTP endpoints for n8n
  dev.ts           seed data for testing the overdue workflow
src/
  app/page.tsx     public page
  app/app/page.tsx signed-in board (tabs)
  components/      tabs and small UI pieces
  middleware.ts    attaches Clerk auth state (checks live in app/app/layout.tsx)
n8n/workflows/     exported workflows (no secrets inside)
```

A loan moves through `requested → approved → returned`, or ends as
`declined` (lender) or `cancelled` (borrower, or an admin removing the
listing). Dates are whole days in UTC.

## Roles and access control

Every rule is enforced inside Convex functions. The UI hides buttons for
convenience only; calling a mutation directly gives the same answer.

| Action | Who |
|---|---|
| See the public list (name + category of available tools) | Anyone |
| Browse all tools, request to borrow | Signed-in users |
| Create a listing | Signed-in users |
| Edit a listing | Its owner |
| Delete a listing | Its owner (not while lent out), or an admin |
| Approve / decline a request | The tool's owner |
| Cancel a request | The borrower, while it's still pending |
| Mark a loan returned | The lender, or an admin |
| See all loans, mark Trusted Lender, see integration health | Admins |

Admin role is granted only from `ADMIN_EMAILS` on the Convex deployment and
only when Clerk reports the email as verified. There is no way to become an
admin from the client.

Business rules checked on the server: you can't borrow your own tool, dates
must be valid and not in the past, a loan lasts at most 30 days and starts at
most 90 days ahead, approved loans for the same tool can't overlap, and a
borrower can have only one open request per tool.

## n8n integration

### Request notification

1. A loan mutation writes a row to `webhookDeliveries` in the same
   transaction and schedules delivery. If the app writes the loan, the event
   exists. There is no "saved but never sent" gap.
2. `webhooks.deliver` signs the stored JSON and POSTs it to n8n with a 10 s
   timeout.
3. n8n verifies the signature on the raw body. Bad or stale signatures get
   `401`, valid ones get `202` straight away so Convex isn't held up by the
   notification itself.
4. n8n composes a message and "sends" it (a logged mock; swap in Send Email,
   Slack or Discord).
5. n8n signs a write-back to `POST /automation/events` with
   `idempotencyKey = notify:<eventId>`.

If n8n is down or answers non-2xx, Convex retries with exponential backoff
(30 s, 1 min, 2 min, 4 min). After 5 attempts the delivery is marked
`failed` and appears on the admin page with a Retry button.

### Overdue reminders

1. Every day at 09:00 UTC n8n signs a `GET /automation/overdue-loans`.
2. Convex returns approved loans past their end date that haven't had a
   successful reminder today. Each one carries
   `reminderKey = overdue:<loanId>:<YYYY-MM-DD>`.
3. n8n sends one reminder per loan. A failure on one loan is recorded as
   `failed` for that loan and doesn't stop the others.
4. n8n writes each result back with the `reminderKey` as idempotency key.

Running the workflow twice on the same day sends nothing new the second
time: the loans are filtered out in step 2, and even a write-back that
arrives twice maps to the same row. A late `failed` never overwrites a
`sent`.

### Errors

Both workflows name **LendLoop: error handler** as their error workflow.
HTTP nodes retry 3 times first. If a run still fails, the error handler logs
it and reports it to Convex as a `workflow_error`, which shows on the admin
page. Failures are visible in three places: n8n's execution list (all
executions are saved), the admin page, and the Convex logs.

The signed-in UI shows recent automation activity on each loan, for example
"Reminder sent 2 days ago".

## Security and data minimization

**Signing.** Both directions use HMAC-SHA256 over `"<timestamp>.<body>"`,
sent as `X-LendLoop-Timestamp` and `X-LendLoop-Signature: sha256=<hex>`.

- Requests older than 5 minutes are rejected, so a captured request can't be
  replayed later.
- Signatures are compared in constant time on both sides.
- For `GET` the signed "body" is the request path, so a signature for one
  endpoint can't be reused on another.
- Missing, stale and wrong signatures all get the same `401`.
- The n8n side verifies the raw request body, so JSON re-serialisation can't
  change what is hashed.

**Secrets.** The shared secret lives in Convex environment variables and in
n8n's environment (`.env.n8n`, read through `$env`). The exported workflow
JSON contains no secrets or URLs. Clerk keys stay in `.env.local`.

**Data minimization.**

- The public page gets tool name and category only, no ids, owners or
  descriptions, and only for tools that are available right now.
- Signed-in users see a lender's first name and Trusted badge, never their
  email or full name.
- A webhook to n8n carries exactly what one message needs: event type, loan
  dates and status, tool name, and the recipient's first name and email. No
  user ids, no Clerk ids, no other party's details.
- The overdue endpoint returns the same minimal set for each borrower.
- n8n forwards only the recipient's address to the notification step.
- Write-backs store kind, status and a short error text; no message bodies.
- `users.me` doesn't return email or the auth token identifier.

**Input limits.** Text fields have length limits on the server, enums are
validated by Convex, and the HTTP endpoints validate bodies with zod and cap
them at 16 KB.

**Errors in the UI.** Only `ConvexError` messages, which are written for
users, are shown. Anything else becomes a generic message, so stack traces
don't leak.

## Testing it by hand

With Convex and n8n running:

```bash
# Create a loan that ended yesterday, then run the reminder workflow twice.
npx convex run dev:seedOverdueLoan
docker compose exec -e N8N_RUNNERS_BROKER_PORT=5690 n8n n8n execute --id=LendLoopOverdue1
docker compose exec -e N8N_RUNNERS_BROKER_PORT=5690 n8n n8n execute --id=LendLoopOverdue1
npx convex data automationEvents      # one reminder row, not two

# An unsigned call is refused.
curl -i -X POST http://localhost:5678/webhook/lendloop/loan-event -d '{}'
```

Functions can be called as a given user from the CLI, which is handy for
checking access rules:

```bash
npx convex run loans:approve '{"loanId":"..."}' \
  --identity '{"subject":"bob","issuer":"https://<your-app>.clerk.accounts.dev"}'
# → ConvexError: You can only answer requests for your own tools.
```

## What I'd change for production

- **Real notifications.** Replace the mock node with email (Resend, SES)
  through n8n credentials, add an unsubscribe preference per user and store
  delivery provider ids.
- **Deduplicate on the n8n side too.** Today a retried webhook can produce a
  second message (the write-back stays idempotent). I'd keep processed
  `eventId`s in a small table or Redis with a TTL and skip repeats.
- **Secret rotation.** Accept two secrets during rotation (current and
  previous) so Convex and n8n can be updated independently.
- **n8n hosting.** Run n8n with Postgres instead of SQLite, external task
  runners, queue mode with workers, HTTPS in front, and basic auth or SSO on
  the editor. Restrict the webhook to Convex's egress where possible.
- **Clerk webhooks.** Sync users from Clerk's `user.created` / `user.updated`
  webhooks (verified with Svix) instead of the client calling `users.store`,
  and handle account deletion by anonymising the user row.
- **Scale.** The catalogue and admin lists take the newest 200 rows; with
  real traffic they need pagination and a precomputed availability field
  updated by the loan mutations.
- **Audit log.** Record admin actions (removing a listing, trust changes)
  in their own table.
- **Tests.** Add `convex-test` unit tests for every access rule and the
  outbox, and a CI job that imports the workflows into a throwaway n8n and
  runs the overdue flow end to end, the way I checked it by hand.
- **Monitoring.** Alert when failed deliveries or workflow errors appear,
  instead of waiting for an admin to open the page.
