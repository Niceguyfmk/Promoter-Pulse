import { type NextRequest, NextResponse } from "next/server";

import { loadTeam, manager } from "@/features/pp/server/core";

export async function GET(request: NextRequest) {
  const month = request.nextUrl.searchParams.get("month") ?? "";
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    return NextResponse.json({ error: "Choose a month." }, { status: 400 });
  }

  try {
    return NextResponse.json(await loadTeam(await manager(), month), {
      headers: { "Cache-Control": "no-store" }
    });
  } catch (error) {
    console.error("[pp] Could not load the team:", error);
    return NextResponse.json({ error: "Could not load the team." }, { status: 500 });
  }
}
