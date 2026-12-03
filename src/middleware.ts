import { clerkMiddleware } from "@clerk/nextjs/server";

// Middleware only attaches Clerk's auth state to the request. Access checks
// live where the data is: /app's layout calls auth.protect(), and every Convex
// function checks the caller's identity and role itself.
export default clerkMiddleware();

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
