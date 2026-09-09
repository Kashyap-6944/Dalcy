import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/** Process liveness for the Publy web service. Does not check the API or Docker. */
export function GET() {
  return NextResponse.json({ status: "ok", service: "Publy Web" });
}
