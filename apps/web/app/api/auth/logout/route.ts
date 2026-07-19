import { NextResponse } from "next/server";
import { clearSession } from "../../../../lib/session.js";
import { webBaseUrl } from "../../../../lib/runtime-config.js";

export async function GET(): Promise<NextResponse> {
  await clearSession();
  return NextResponse.redirect(new URL("/api/auth/login", webBaseUrl()));
}
