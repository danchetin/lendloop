"use client";

import { UserButton } from "@clerk/nextjs";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "../../../convex/_generated/api";
import { AdminTab } from "@/components/AdminTab";
import { BrowseTab } from "@/components/BrowseTab";
import { ListingsTab } from "@/components/ListingsTab";
import { LoansTab } from "@/components/LoansTab";
import { Empty } from "@/components/ui";

type Tab = "browse" | "listings" | "requests" | "incoming" | "admin";

/** Makes sure a users row exists for the signed-in Clerk user. */
function useStoreUser() {
  const { isAuthenticated } = useConvexAuth();
  const store = useMutation(api.users.store);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!isAuthenticated) return;
    store().then(() => setReady(true));
  }, [isAuthenticated, store]);
  return ready;
}

export default function AppPage() {
  const { isLoading } = useConvexAuth();
  const ready = useStoreUser();
  const me = useQuery(api.users.me, ready ? {} : "skip");
  const [tab, setTab] = useState<Tab>("browse");

  const tabs: { id: Tab; label: string }[] = [
    { id: "browse", label: "All tools" },
    { id: "listings", label: "My listings" },
    { id: "requests", label: "My requests" },
    { id: "incoming", label: "Incoming requests" },
    ...(me?.role === "admin" ? [{ id: "admin" as const, label: "Admin" }] : []),
  ];

  return (
    <div className="mx-auto max-w-4xl px-4 py-6">
      <header className="mb-6 flex items-center justify-between">
        <Link href="/" className="text-lg font-semibold">
          LendLoop
        </Link>
        <div className="flex items-center gap-3 text-sm text-stone-600">
          {me && <span className="hidden sm:inline">Hi, {me.name.split(" ")[0]}</span>}
          <UserButton />
        </div>
      </header>

      <nav className="mb-6 flex gap-1 overflow-x-auto border-b border-stone-200">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`whitespace-nowrap px-3 py-2 text-sm ${
              tab === t.id
                ? "border-b-2 border-emerald-700 font-medium text-emerald-800"
                : "text-stone-600 hover:text-stone-900"
            }`}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {isLoading || !me ? (
        <Empty>Loading…</Empty>
      ) : (
        <main>
          {tab === "browse" && <BrowseTab isAdmin={me.role === "admin"} />}
          {tab === "listings" && <ListingsTab />}
          {tab === "requests" && <LoansTab as="borrower" />}
          {tab === "incoming" && <LoansTab as="lender" />}
          {tab === "admin" && me.role === "admin" && <AdminTab />}
        </main>
      )}
    </div>
  );
}
