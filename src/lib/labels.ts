import { CATEGORIES, CONDITIONS, type Category } from "../../convex/lib/validators";

export { CATEGORIES, CONDITIONS };
export type { Category };

export const CATEGORY_LABEL: Record<Category, string> = {
  power_tools: "Power tools",
  hand_tools: "Hand tools",
  garden: "Garden",
  kitchen: "Kitchen",
  camping: "Camping",
  cleaning: "Cleaning",
  other: "Other",
};

export function errorMessage(err: unknown): string {
  // ConvexError carries a message meant for users. Anything else is a bug or
  // a network problem, and its text shouldn't leak into the UI.
  if (err && typeof err === "object" && "data" in err && typeof err.data === "string") {
    return err.data;
  }
  return "Something went wrong. Please try again.";
}

export function timeAgo(ms: number): string {
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? "1 day ago" : `${d} days ago`;
}

export function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}
