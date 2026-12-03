"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../convex/_generated/api";
import { CATEGORY_LABEL } from "@/lib/labels";
import { Activity, Badge, Button, Card, Empty, ErrorText, TrustedBadge, useAction } from "./ui";

type Loan = FunctionReturnType<typeof api.loans.myRequests>[number];

/** "My requests" (as borrower) and "Incoming requests" (as lender) share one view. */
export function LoansTab({ as }: { as: "borrower" | "lender" }) {
  const mine = useQuery(api.loans.myRequests, as === "borrower" ? {} : "skip");
  const incoming = useQuery(api.loans.incoming, as === "lender" ? {} : "skip");
  const loans = as === "borrower" ? mine : incoming;

  if (loans === undefined) return <Empty>Loading…</Empty>;
  if (loans.length === 0) {
    return (
      <Empty>
        {as === "borrower"
          ? "You haven't asked to borrow anything yet."
          : "No one has asked for your tools yet."}
      </Empty>
    );
  }
  return (
    <div className="space-y-3">
      {loans.map((loan) => (
        <LoanRow key={loan._id} loan={loan} as={as} />
      ))}
    </div>
  );
}

function LoanRow({ loan, as }: { loan: Loan; as: "borrower" | "lender" }) {
  const approve = useMutation(api.loans.approve);
  const decline = useMutation(api.loans.decline);
  const cancel = useMutation(api.loans.cancel);
  const markReturned = useMutation(api.loans.markReturned);
  const action = useAction();

  return (
    <Card>
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold">{loan.toolName}</h3>
          <p className="text-xs text-stone-500">
            {loan.toolCategory ? `${CATEGORY_LABEL[loan.toolCategory]} · ` : ""}
            {loan.startDate} to {loan.endDate}
          </p>
        </div>
        <Badge
          status={loan.overdue ? "overdue" : loan.status}
          label={loan.overdue ? "overdue" : undefined}
        />
      </div>
      <div className="mt-2 flex items-center gap-2 text-xs text-stone-500">
        <span>
          {as === "borrower" ? "Lender" : "Borrower"}: {loan.otherPartyFirstName}
        </span>
        {as === "borrower" && loan.otherPartyTrusted && <TrustedBadge />}
      </div>
      <Activity items={loan.activity} />

      <div className="mt-3 flex gap-2">
        {as === "lender" && loan.status === "requested" && (
          <>
            <Button disabled={action.pending} onClick={() => action.run(() => approve({ loanId: loan._id }))}>
              Approve
            </Button>
            <Button variant="secondary" disabled={action.pending} onClick={() => action.run(() => decline({ loanId: loan._id }))}>
              Decline
            </Button>
          </>
        )}
        {as === "lender" && loan.status === "approved" && (
          <Button disabled={action.pending} onClick={() => action.run(() => markReturned({ loanId: loan._id }))}>
            Mark returned
          </Button>
        )}
        {as === "borrower" && loan.status === "requested" && (
          <Button variant="secondary" disabled={action.pending} onClick={() => action.run(() => cancel({ loanId: loan._id }))}>
            Cancel request
          </Button>
        )}
      </div>
      <ErrorText error={action.error} />
    </Card>
  );
}
