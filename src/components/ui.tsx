"use client";

import { useState, type ReactNode } from "react";
import { errorMessage, timeAgo } from "@/lib/labels";

export function Button({
  children,
  onClick,
  variant = "primary",
  type = "button",
  disabled,
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: "primary" | "secondary" | "danger";
  type?: "button" | "submit";
  disabled?: boolean;
}) {
  const styles = {
    primary: "bg-emerald-700 text-white hover:bg-emerald-800",
    secondary: "border border-stone-300 bg-white hover:bg-stone-50",
    danger: "border border-red-200 bg-white text-red-700 hover:bg-red-50",
  }[variant];
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`rounded-lg px-3 py-1.5 text-sm font-medium disabled:opacity-50 ${styles}`}
    >
      {children}
    </button>
  );
}

/** Runs a mutation, tracks pending state and turns errors into a readable message. */
export function useAction() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(fn: () => Promise<unknown>) {
    setPending(true);
    setError(null);
    try {
      await fn();
      return true;
    } catch (err) {
      setError(errorMessage(err));
      return false;
    } finally {
      setPending(false);
    }
  }
  return { pending, error, run };
}

export function ErrorText({ error }: { error: string | null }) {
  if (!error) return null;
  return <p className="mt-2 text-sm text-red-700">{error}</p>;
}

const STATUS_STYLE: Record<string, string> = {
  available: "bg-emerald-50 text-emerald-800",
  on_loan: "bg-amber-50 text-amber-800",
  requested: "bg-sky-50 text-sky-800",
  approved: "bg-emerald-50 text-emerald-800",
  declined: "bg-stone-100 text-stone-600",
  cancelled: "bg-stone-100 text-stone-600",
  returned: "bg-stone-100 text-stone-600",
  overdue: "bg-red-50 text-red-700",
};

export function Badge({ status, label }: { status: string; label?: string }) {
  return (
    <span
      className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS_STYLE[status] ?? "bg-stone-100"}`}
    >
      {label ?? status.replace("_", " ")}
    </span>
  );
}

export function TrustedBadge() {
  return (
    <span className="rounded-full bg-violet-50 px-2 py-0.5 text-xs font-medium text-violet-800">
      Trusted lender
    </span>
  );
}

export function Card({ children }: { children: ReactNode }) {
  return <div className="rounded-xl border border-stone-200 bg-white p-4">{children}</div>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-8 text-center text-stone-500">{children}</p>;
}

const ACTIVITY_LABEL = {
  request_notification: "Notification",
  overdue_reminder: "Reminder",
  workflow_error: "Automation error",
} as const;

export function Activity({
  items,
}: {
  items: { kind: keyof typeof ACTIVITY_LABEL; status: "sent" | "failed"; at: number }[];
}) {
  if (items.length === 0) return null;
  return (
    <ul className="mt-2 space-y-0.5 text-xs text-stone-500">
      {items.map((a, i) => (
        <li key={i}>
          {ACTIVITY_LABEL[a.kind]} {a.status === "sent" ? "sent" : "failed"} {timeAgo(a.at)}
        </li>
      ))}
    </ul>
  );
}

export const inputClass =
  "w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none";
