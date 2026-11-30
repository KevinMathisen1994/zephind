import { Router } from "express";
import { db, type Doc } from "../db";
import { HttpError, requireOwned, requireUserId } from "../auth/authz";
import { getCachedDealScore } from "../lib/dealScore";
import { route } from "./handler";

/** Ported from convex/matching.js. */
export const matchingRouter = Router();

// scoreDetail is ~85% of a match row and only the opened property shows it (fetched via /by-listing);
// list rows keep the one field the 割安 badge reads.
const MATCH_LIST_COLUMNS =
  "_id,_creationTime,userId,orderId,listingId,score,status,evaluation,marketAvgPricePerSqm:scoreDetail->marketAvgPricePerSqm";
const STALE_MS = 14 * 24 * 60 * 60 * 1000;

function slimMatch({ marketAvgPricePerSqm, ...m }: Doc): Doc {
  return marketAvgPricePerSqm != null ? { ...m, scoreDetail: { marketAvgPricePerSqm } } : (m as Doc);
}

/** List rows: slim, and without listings the UI hides as taken down (scraped, unseen for 14 days; same rule as Orders.tsx isStale). */
async function listRows(matches: Doc[]): Promise<Doc[]> {
  return (await attachDealFields(matches.map(slimMatch), true)).filter((m) => !m._stale).map(({ _stale, ...m }) => m as Doc);
}

async function attachDealFields(matches: Doc[], markStale = false): Promise<Doc[]> {
  const listingIds = [...new Set(matches.map((m) => m.listingId).filter((id): id is string => Boolean(id)))];
  if (listingIds.length === 0) return matches;

  const byId = new Map<string, Record<string, any>>();
  try {
    const rows = await db.selectIn(
      "listings",
      markStale ? "_id,dealScore,dealSignals,dealFlags,dealScoredAt,source,lastSeenAt" : "_id,dealScore,dealSignals,dealFlags,dealScoredAt",
      "_id",
      listingIds,
    );
    for (const r of rows) byId.set(r._id, r);
  } catch {
    // Migration 0014 may not exist in older deployments; fall back to memory cache.
  }

  const now = Date.now();
  return matches.map((m) => {
    const row = m.listingId ? byId.get(m.listingId) : undefined;
    if (markStale && row && row.source !== "email" && row.lastSeenAt != null && now - Number(row.lastSeenAt) > STALE_MS) {
      return { ...m, _stale: true };
    }
    const l = row ?? (m.listingId ? getCachedDealScore(m.listingId) : null);
    if (!l || l.dealScore == null) return m;
    return {
      ...m,
      dealScore: l.dealScore,
      dealSignals: l.dealSignals ?? [],
      dealFlags: l.dealFlags ?? [],
      dealScoredAt: l.dealScoredAt,
    };
  });
}

// Lists are the newest 1000 rows (PostgREST max-rows); counts come from /summary.
matchingRouter.get("/", route(async (req) =>
  listRows(await db.list("matching", {
    where: { userId: requireUserId(req) },
    order: { by: "_creationTime", desc: true },
    columns: MATCH_LIST_COLUMNS,
  }))));

/** Per-order totals: { orderId, total, new24h, high, new24hHigh }[]. */
matchingRouter.get("/summary", route(async (req) => {
  const userId = requireUserId(req);
  const { data, error } = await db.raw.rpc("matching_summary", { p_user_id: userId });
  if (error) throw new HttpError(500, `matching summary: ${error.message}`);
  // bigint arrives as string from PostgREST.
  return (data ?? []).map((r: Record<string, unknown>) => ({
    orderId: r.orderId,
    total: Number(r.total),
    new24h: Number(r.new24h),
    high: Number(r.high),
    new24hHigh: Number(r.new24hHigh),
  }));
}));

matchingRouter.get("/by-order/:orderId", route(async (req) => {
  // The caller must own the parent ORDER.
  const { userId } = await requireOwned(req, "orders", req.params.orderId, "オーダー");
  // Second filter on the match's own userId: matching.orderId is a plain string
  // column, so owning the order alone would not stop a legacy or mis-owned row
  // from leaking through.
  // All rows, not the newest 1000: big orders hold 10k+ matches.
  return listRows(
    await db.listAll("matching", {
      where: { orderId: req.params.orderId, userId },
      order: { by: "_creationTime", desc: true },
      columns: MATCH_LIST_COLUMNS,
    }),
  );
}));

matchingRouter.get("/by-listing/:listingId", route(async (req) => {
  const userId = requireUserId(req);
  return attachDealFields(
    await db.list("matching", { where: { listingId: req.params.listingId, userId } }),
  );
}));

matchingRouter.post("/", route(async (req) => {
  const userId = requireUserId(req);
  const { orderId, listingId, score, status } = req.body ?? {};
  // Idempotent per (order, listing), scoped to the caller — unscoped, the
  // lookup could hand out another account's match id.
  if (orderId && listingId) {
    const existing = await db.first("matching", { where: { orderId, listingId, userId } });
    if (existing) return existing._id;
  }
  return db.insert("matching", {
    orderId, listingId, score,
    userId,
    status: status || "pending",
  });
}));

/** evaluation | score | scoreDetail, one patch each, all ownership-checked. */
for (const field of ["evaluation", "score", "scoreDetail"] as const) {
  matchingRouter.patch(`/:id/${field}`, route(async (req) => {
    await requireOwned(req, "matching", req.params.id, "マッチング");
    if (req.body?.[field] === undefined) throw new Error(`${field} is required`);
    await db.patch("matching", req.params.id, { [field]: req.body[field] });
    return { ok: true };
  }));
}

matchingRouter.delete("/:id", route(async (req) => {
  await requireOwned(req, "matching", req.params.id, "マッチング");
  await db.delete("matching", req.params.id);
  return { ok: true };
}));
