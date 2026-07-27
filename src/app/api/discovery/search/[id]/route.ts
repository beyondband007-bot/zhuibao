import { NextRequest, NextResponse } from "next/server";
import { asc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import {
  productCandidateImages,
  productCandidateSources,
  productCandidates,
  productSearches,
} from "@/lib/db/schema";
import { apiError } from "@/lib/api-error";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const db = getDb();
  const [search] = await db.select().from(productSearches).where(eq(productSearches.id, id));
  if (!search) return apiError(req, "搜索任务不存在", "Search not found", 404);
  const rows = await db.select().from(productCandidates)
    .where(eq(productCandidates.searchId, id))
    .orderBy(asc(productCandidates.id));
  const candidates = await Promise.all(rows.map(async (candidate) => {
    const [sources, images] = await Promise.all([
      db.select().from(productCandidateSources)
        .where(eq(productCandidateSources.candidateId, candidate.id))
        .orderBy(asc(productCandidateSources.sourceRank)),
      db.select().from(productCandidateImages)
        .where(eq(productCandidateImages.candidateId, candidate.id))
        .orderBy(asc(productCandidateImages.position)),
    ]);
    return { ...candidate, sources, images };
  }));
  candidates.sort((a, b) =>
    b.popularityScore - a.popularityScore ||
    b.confidenceScore - a.confidenceScore
  );
  return NextResponse.json({ search, candidates });
}
