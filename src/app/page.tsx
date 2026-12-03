"use client";

import { Show, SignInButton } from "@clerk/nextjs";
import { useQuery } from "convex/react";
import Link from "next/link";
import { api } from "../../convex/_generated/api";
import { CATEGORY_LABEL } from "@/lib/labels";

export default function PublicPage() {
  const tools = useQuery(api.tools.listPublic);

  return (
    <main className="mx-auto max-w-3xl px-4 py-12 sm:py-20">
      <header className="mb-12">
        <p className="text-sm font-medium uppercase tracking-widest text-emerald-700">
          LendLoop
        </p>
        <h1 className="mt-2 text-4xl font-semibold tracking-tight sm:text-5xl">
          Borrow what you need.
          <br />
          Lend what you don&apos;t.
        </h1>
        <p className="mt-4 max-w-xl text-stone-600">
          A tool-lending board for your neighborhood. List the drill you use twice
          a year, borrow a tent for the weekend.
        </p>
        <div className="mt-8">
          <Show when="signed-out">
            <SignInButton mode="modal" forceRedirectUrl="/app">
              <button className="rounded-lg bg-emerald-700 px-5 py-2.5 font-medium text-white hover:bg-emerald-800">
                Sign in to lend or borrow
              </button>
            </SignInButton>
          </Show>
          <Show when="signed-in">
            <Link
              href="/app"
              className="inline-block rounded-lg bg-emerald-700 px-5 py-2.5 font-medium text-white hover:bg-emerald-800"
            >
              Open your board
            </Link>
          </Show>
        </div>
      </header>

      <section>
        <h2 className="mb-4 text-lg font-semibold">Available now</h2>
        {tools === undefined ? (
          <p className="text-stone-500">Loading…</p>
        ) : tools.length === 0 ? (
          <p className="text-stone-500">Nothing listed yet. Be the first to lend something.</p>
        ) : (
          <ul className="divide-y divide-stone-200 rounded-xl border border-stone-200 bg-white">
            {tools.map((tool, i) => (
              <li key={i} className="flex items-center justify-between px-4 py-3">
                <span className="font-medium">{tool.name}</span>
                <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-xs text-stone-600">
                  {CATEGORY_LABEL[tool.category]}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
