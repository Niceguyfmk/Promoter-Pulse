import { NextResponse } from "next/server";

import { context, loadApp } from "@/features/pp/server/core";

// Reads are plain GET requests: unlike server actions, they do not queue behind each other.
export async function GET() {
  try {
    return NextResponse.json(await loadApp(await context()), {
      headers: { "Cache-Control": "no-store" }
    });
  } catch (error) {
    console.error("[pp] Could not load data:", error);
    return NextResponse.json({ error: "Could not load your data." }, { status: 500 });
  }
}
