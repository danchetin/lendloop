"use client";

import { useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { timeAgo } from "@/lib/labels";
import { Badge, Button, Card, Empty, ErrorText, useAction } from "./ui";

export function AdminTab() {
  return (
    <div className="space-y-8">
      <IntegrationHealth />
      <Users />
      <AllLoans />
    </div>
  );
}

function IntegrationHealth() {
  const health = useQuery(api.admin.integrationHealth);
  const retry = useMutation(api.webhooks.retry);
  const action = useAction();
  if (!health) return null;

  const ok =
    health.failedDeliveries.length === 0 &&
    health.automationFailures.length === 0;

  return (
    <section>
      <h3 className="mb-3 font-semibold">Automation health</h3>
      <Card>
        {ok && health.pendingDeliveries.length === 0 ? (
          <p className="text-sm text-emerald-800">All webhooks delivered, no failed workflow runs.</p>
        ) : (
          <div className="space-y-4 text-sm">
            {health.pendingDeliveries.length > 0 && (
              <p className="text-stone-600">
                {health.pendingDeliveries.length} webhook(s) waiting for retry.
              </p>
            )}
            {health.failedDeliveries.map((d) => (
              <div key={d._id} className="flex items-center justify-between gap-2">
                <span>
                  <b>{d.event}</b> failed after {d.attempts} attempts ({d.lastError}),{" "}
                  {timeAgo(d._creationTime)}
                </span>
                <Button variant="secondary" disabled={action.pending} onClick={() => action.run(() => retry({ deliveryId: d._id }))}>
                  Retry
                </Button>
              </div>
            ))}
            {health.automationFailures.map((f) => (
              <p key={f._id} className="text-red-700">
                {f.kind.replace("_", " ")} failed {timeAgo(f._creationTime)}
                {f.detail ? `: ${f.detail}` : ""}
              </p>
            ))}
          </div>
        )}
        <ErrorText error={action.error} />
      </Card>
    </section>
  );
}

function Users() {
  const users = useQuery(api.admin.users);
  const setTrusted = useMutation(api.admin.setTrustedLender);
  const action = useAction();
  if (users === undefined) return <Empty>Loading…</Empty>;

  return (
    <section>
      <h3 className="mb-3 font-semibold">Members</h3>
      <Card>
        <ul className="divide-y divide-stone-100">
          {users.map((u) => (
            <li key={u._id} className="flex items-center justify-between py-2 text-sm">
              <span>
                {u.name}
                {u.role === "admin" && <span className="ml-2 text-xs text-stone-500">admin</span>}
              </span>
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={u.trustedLender}
                  disabled={action.pending}
                  onChange={(e) => action.run(() => setTrusted({ userId: u._id, trusted: e.target.checked }))}
                />
                Trusted lender
              </label>
            </li>
          ))}
        </ul>
        <ErrorText error={action.error} />
      </Card>
    </section>
  );
}

function AllLoans() {
  const loans = useQuery(api.admin.allLoans);
  if (loans === undefined) return <Empty>Loading…</Empty>;

  return (
    <section>
      <h3 className="mb-3 font-semibold">All loans</h3>
      {loans.length === 0 ? (
        <Empty>No loans yet.</Empty>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-stone-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-stone-50 text-xs text-stone-500">
              <tr>
                <th className="px-3 py-2">Tool</th>
                <th className="px-3 py-2">Lender</th>
                <th className="px-3 py-2">Borrower</th>
                <th className="px-3 py-2">Dates</th>
                <th className="px-3 py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {loans.map((l) => (
                <tr key={l._id}>
                  <td className="px-3 py-2">{l.toolName}</td>
                  <td className="px-3 py-2">{l.lenderName}</td>
                  <td className="px-3 py-2">{l.borrowerName}</td>
                  <td className="whitespace-nowrap px-3 py-2">{l.startDate} to {l.endDate}</td>
                  <td className="px-3 py-2">
                    <Badge status={l.overdue ? "overdue" : l.status} label={l.overdue ? "overdue" : undefined} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
