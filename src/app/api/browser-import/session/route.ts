import { NextResponse } from "next/server";
import { issueBrowserImportToken } from "@/lib/browser-import-session";

export async function POST() {
  return NextResponse.json(issueBrowserImportToken(), {
    headers: { "Cache-Control": "no-store" },
  });
}
