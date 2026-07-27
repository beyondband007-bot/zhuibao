import { NextResponse } from "next/server";
import { getPublicRuntimeConfig } from "@/lib/server-runtime-config";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(getPublicRuntimeConfig(), {
    headers: { "Cache-Control": "no-store" },
  });
}
