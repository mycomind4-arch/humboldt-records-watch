import { NextResponse } from "next/server";
import { clearSession } from "../../../../lib/session";
import { webBaseUrl } from "../../../../lib/runtime-config";

export async function GET(): Promise<NextResponse> {
  await clearSession();
  return NextResponse.redirect(new URL("/api/auth/login", webBaseUrl()));
}
