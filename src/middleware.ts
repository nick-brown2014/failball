import { withAuth } from "next-auth/middleware"

export default withAuth({ pages: { signIn: "/auth/signin" } })

export const config = {
  // Protect these routes - require authentication
  matcher: [
    "/dashboard/:path*",
    "/leagues/:path*",
    "/teams/:path*",
    "/draft/:path*",
  ],
}
