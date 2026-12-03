import { auth } from "@clerk/nextjs/server";

// Signed-out visitors are sent to sign-in before the board shell renders.
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await auth.protect();
  return children;
}
