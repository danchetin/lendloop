import { mutation, query } from "./_generated/server";
import { getCurrentUser } from "./lib/auth";

function adminEmails(): Set<string> {
  return new Set(
    (process.env.ADMIN_EMAILS ?? "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  );
}

/**
 * Creates or refreshes the user row for the signed-in Clerk user.
 * Called by the client right after sign-in.
 *
 * Admin role is granted only from the ADMIN_EMAILS deployment variable and
 * only for a verified email, so nobody can make themselves admin from the
 * client. Roles are never demoted here, so an admin can't lose access by
 * changing their display name.
 */
export const store = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not signed in");

    const email = identity.email?.toLowerCase();
    // Never fall back to the email: the name is shown to other users.
    const name = identity.name?.trim() || identity.givenName?.trim() || "Neighbor";
    const shouldBeAdmin =
      !!email && identity.emailVerified === true && adminEmails().has(email);

    const existing = await ctx.db
      .query("users")
      .withIndex("by_token", (q) =>
        q.eq("tokenIdentifier", identity.tokenIdentifier),
      )
      .unique();

    if (existing) {
      const patch: Partial<typeof existing> = {};
      if (existing.name !== name) patch.name = name;
      if (existing.email !== email) patch.email = email;
      if (shouldBeAdmin && existing.role !== "admin") patch.role = "admin";
      if (Object.keys(patch).length > 0) await ctx.db.patch(existing._id, patch);
      return existing._id;
    }

    return await ctx.db.insert("users", {
      tokenIdentifier: identity.tokenIdentifier,
      name,
      email,
      role: shouldBeAdmin ? "admin" : "user",
      trustedLender: false,
    });
  },
});

/** What the UI needs to know about the current user. No token, no email. */
export const me = query({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    return {
      _id: user._id,
      name: user.name,
      role: user.role,
      trustedLender: user.trustedLender,
    };
  },
});
