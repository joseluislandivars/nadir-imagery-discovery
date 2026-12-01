import { NextResponse, type NextRequest } from "next/server";
import { platformClientAddress } from "@/lib/client-address";

export function proxy(request: NextRequest) {
  const current = platformClientAddress(request.headers);
  if (!current.startsWith("anon:")) return NextResponse.next();
  const token = crypto.randomUUID().replaceAll("-", "");
  const headers = new Headers(request.headers);
  headers.set("x-nadir-visitor", token);
  const response = NextResponse.next({ request: { headers } });
  response.cookies.set("nadir_rl", token, {
    httpOnly: true,
    sameSite: "lax",
    secure: request.nextUrl.protocol === "https:",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
  return response;
}

export const config = {
  matcher: ["/api/:path*"],
};
