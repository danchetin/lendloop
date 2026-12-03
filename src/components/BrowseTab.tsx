"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { CATEGORIES, CATEGORY_LABEL, todayUtc, type Category } from "@/lib/labels";
import { Badge, Button, Card, Empty, ErrorText, TrustedBadge, inputClass, useAction } from "./ui";

export function BrowseTab({ isAdmin }: { isAdmin: boolean }) {
  const [category, setCategory] = useState<Category | "">("");
  const tools = useQuery(api.tools.list, category ? { category } : {});

  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-2">
        <FilterChip active={category === ""} onClick={() => setCategory("")}>
          All
        </FilterChip>
        {CATEGORIES.map((c) => (
          <FilterChip key={c} active={category === c} onClick={() => setCategory(c)}>
            {CATEGORY_LABEL[c]}
          </FilterChip>
        ))}
      </div>

      {tools === undefined ? (
        <Empty>Loading…</Empty>
      ) : tools.length === 0 ? (
        <Empty>No tools in this category yet.</Empty>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {tools.map((tool) => (
            <ToolCard key={tool._id} tool={tool} isAdmin={isAdmin} />
          ))}
        </div>
      )}
    </div>
  );
}

function FilterChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`rounded-full px-3 py-1 text-sm ${
        active ? "bg-stone-900 text-white" : "bg-white text-stone-700 ring-1 ring-stone-200"
      }`}
    >
      {children}
    </button>
  );
}

type Tool = FunctionReturnType<typeof api.tools.list>[number];

function ToolCard({ tool, isAdmin }: { tool: Tool; isAdmin: boolean }) {
  const [open, setOpen] = useState(false);
  const remove = useMutation(api.tools.remove);
  const action = useAction();

  return (
    <Card>
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold">{tool.name}</h3>
          <p className="text-xs text-stone-500">
            {CATEGORY_LABEL[tool.category]} · {tool.condition} condition
          </p>
        </div>
        <Badge status={tool.availability} />
      </div>
      {tool.description && <p className="mt-2 text-sm text-stone-700">{tool.description}</p>}
      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-stone-500">
        <span>{tool.isMine ? "Your listing" : `Lent by ${tool.ownerFirstName}`}</span>
        {tool.ownerTrusted && <TrustedBadge />}
        {tool.nextBookedFrom && <span>Booked from {tool.nextBookedFrom}</span>}
      </div>

      <div className="mt-3 flex gap-2">
        {!tool.isMine && !open && (
          <Button onClick={() => setOpen(true)}>Request to borrow</Button>
        )}
        {isAdmin && !tool.isMine && (
          <Button
            variant="danger"
            disabled={action.pending}
            onClick={() => {
              if (confirm(`Remove "${tool.name}"? Open requests on it will be cancelled.`)) {
                void action.run(() => remove({ toolId: tool._id }));
              }
            }}
          >
            Remove listing
          </Button>
        )}
      </div>
      <ErrorText error={action.error} />
      {open && <RequestForm toolId={tool._id} onDone={() => setOpen(false)} />}
    </Card>
  );
}

function RequestForm({ toolId, onDone }: { toolId: Id<"tools">; onDone: () => void }) {
  const today = todayUtc();
  const [startDate, setStart] = useState(today);
  const [endDate, setEnd] = useState(today);
  const [sent, setSent] = useState(false);
  const request = useMutation(api.loans.request);
  const action = useAction();

  if (sent) {
    return <p className="mt-3 text-sm text-emerald-800">Request sent. The lender will be notified.</p>;
  }

  return (
    <form
      className="mt-3 space-y-2 border-t border-stone-100 pt-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await action.run(() => request({ toolId, startDate, endDate }))) setSent(true);
      }}
    >
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs text-stone-600">
          From
          <input type="date" min={today} value={startDate} onChange={(e) => setStart(e.target.value)} className={inputClass} required />
        </label>
        <label className="text-xs text-stone-600">
          To
          <input type="date" min={startDate} value={endDate} onChange={(e) => setEnd(e.target.value)} className={inputClass} required />
        </label>
      </div>
      <div className="flex gap-2">
        <Button type="submit" disabled={action.pending}>Send request</Button>
        <Button variant="secondary" onClick={onDone}>Cancel</Button>
      </div>
      <ErrorText error={action.error} />
    </form>
  );
}
