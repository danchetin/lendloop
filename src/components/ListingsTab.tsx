"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Condition } from "../../convex/lib/validators";
import { CATEGORIES, CATEGORY_LABEL, CONDITIONS, type Category } from "@/lib/labels";
import { Badge, Button, Card, Empty, ErrorText, inputClass, useAction } from "./ui";

type Listing = FunctionReturnType<typeof api.tools.mine>[number];
type Fields = { name: string; category: Category; condition: Condition; description: string };

const EMPTY: Fields = { name: "", category: "power_tools", condition: "good", description: "" };

export function ListingsTab() {
  const listings = useQuery(api.tools.mine);
  const create = useMutation(api.tools.create);

  return (
    <div className="space-y-6">
      <Card>
        <h3 className="mb-3 font-semibold">List a tool</h3>
        <ToolForm submitLabel="List tool" onSubmit={(f) => create(f)} resetOnSuccess />
      </Card>

      {listings === undefined ? (
        <Empty>Loading…</Empty>
      ) : listings.length === 0 ? (
        <Empty>You haven&apos;t listed anything yet.</Empty>
      ) : (
        <div className="space-y-3">
          {listings.map((t) => (
            <ListingRow key={t._id} listing={t} />
          ))}
        </div>
      )}
    </div>
  );
}

function ListingRow({ listing }: { listing: Listing }) {
  const [editing, setEditing] = useState(false);
  const update = useMutation(api.tools.update);
  const remove = useMutation(api.tools.remove);
  const action = useAction();

  return (
    <Card>
      {editing ? (
        <ToolForm
          initial={listing}
          submitLabel="Save"
          onSubmit={async (f) => {
            await update({ toolId: listing._id, ...f });
            setEditing(false);
          }}
          onCancel={() => setEditing(false)}
        />
      ) : (
        <>
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="font-semibold">{listing.name}</h3>
              <p className="text-xs text-stone-500">
                {CATEGORY_LABEL[listing.category]} · {listing.condition} condition
              </p>
            </div>
            <Badge status={listing.availability} />
          </div>
          {listing.description && <p className="mt-2 text-sm text-stone-700">{listing.description}</p>}
          <div className="mt-3 flex gap-2">
            <Button variant="secondary" onClick={() => setEditing(true)}>Edit</Button>
            <Button
              variant="danger"
              disabled={action.pending}
              onClick={() => {
                if (confirm(`Delete "${listing.name}"?`)) {
                  void action.run(() => remove({ toolId: listing._id }));
                }
              }}
            >
              Delete
            </Button>
          </div>
          <ErrorText error={action.error} />
        </>
      )}
    </Card>
  );
}

function ToolForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
  resetOnSuccess,
}: {
  initial?: Fields;
  submitLabel: string;
  onSubmit: (f: Fields) => Promise<unknown>;
  onCancel?: () => void;
  resetOnSuccess?: boolean;
}) {
  const [f, setF] = useState<Fields>(
    initial
      ? { name: initial.name, category: initial.category, condition: initial.condition, description: initial.description }
      : EMPTY,
  );
  const action = useAction();

  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if ((await action.run(() => onSubmit(f))) && resetOnSuccess) setF(EMPTY);
      }}
    >
      <input
        className={inputClass}
        placeholder="Name, e.g. Cordless drill"
        value={f.name}
        maxLength={80}
        required
        onChange={(e) => setF({ ...f, name: e.target.value })}
      />
      <div className="grid grid-cols-2 gap-2">
        <select
          className={inputClass}
          value={f.category}
          onChange={(e) => setF({ ...f, category: e.target.value as Category })}
        >
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>
          ))}
        </select>
        <select
          className={inputClass}
          value={f.condition}
          onChange={(e) => setF({ ...f, condition: e.target.value as Condition })}
        >
          {CONDITIONS.map((c) => (
            <option key={c} value={c}>{c[0].toUpperCase() + c.slice(1)}</option>
          ))}
        </select>
      </div>
      <textarea
        className={inputClass}
        placeholder="Short description (optional)"
        rows={2}
        maxLength={500}
        value={f.description}
        onChange={(e) => setF({ ...f, description: e.target.value })}
      />
      <div className="flex gap-2">
        <Button type="submit" disabled={action.pending}>{submitLabel}</Button>
        {onCancel && <Button variant="secondary" onClick={onCancel}>Cancel</Button>}
      </div>
      <ErrorText error={action.error} />
    </form>
  );
}
