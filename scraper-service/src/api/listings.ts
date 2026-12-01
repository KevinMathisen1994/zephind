import { Router, type Request } from "express";
import { db, type Doc } from "../db";
import { requireUserId } from "../auth/authz";
import { attachDealScoreFallback } from "../lib/dealScore";
import { route } from "./handler";

/**
 * Ported from convex/listings.js.
 *
 * Reads stay shared by design (scraped portal data is common infrastructure);
 * writes require a signed-in caller. Shared is not the same as unauthenticated.
 */
export const listingsRouter = Router();

const LISTING_FIELDS = [
  "address", "ward", "price", "area", "buildYear", "source", "status", "url",
  "description", "title", "rooms", "layout", "station", "walkMinutes",
  "buildingCoverageRatio", "floorAreaRatio", "propertyType",
  "structure", "structureType", "totalUnits", "floor", "elevators",
  "roadWidth", "frontage", "yield",
  "previousPrice", "initialPrice", "priceDropPct", "priceDropped", "priceChangedAt",
] as const;

/** Scraped listings are shared; email listings hold someone's mail, so only their owner sees them. */
const visibleTo = (req: Request) => (row: Doc | null): row is Doc =>
  !!row && (row.source !== "email" || (!!row.userId && row.userId === req.identity?.subject));

function num(v: unknown): number | undefined {
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

listingsRouter.get("/", route(async (req) => {
  const ward = typeof req.query.ward === "string" ? req.query.ward : undefined;
  const priceMin = num(req.query.priceMin);
  const priceMax = num(req.query.priceMax);
  const sort = typeof req.query.sort === "string" ? req.query.sort : undefined;
  const limit = Math.min(num(req.query.limit) || 1000, 8000);

  let q = db.raw.from("listings").select("*");
  if (ward) q = q.eq("ward", ward);
  // Price bounds were applied client-side in Convex because the index was on
  // ward; Postgres can do both, so they move into the query and stop the 8000
  // row ceiling from being spent on rows that are filtered out anyway.
  if (priceMin != null) q = q.or(`price.is.null,price.gte.${priceMin}`);
  if (priceMax != null) q = q.or(`price.is.null,price.lte.${priceMax}`);
  if (sort === "dealScore") q = q.order("dealScore", { ascending: false, nullsFirst: false });
  const { data, error } = await q.limit(limit);
  if (error) throw new Error(`list listings: ${error.message}`);
  // shortcut: filtered after the limit, so other users' email rows can use up part of it; move into the query if that matters.
  return attachDealScoreFallback((data ?? []).filter(visibleTo(req)));
}));

// Every column except specs/dealSignals/dealFlags/emailBody/emailAttachments: ~60% of a row, only shown when a
// listing is opened (deal signals already ride on the match rows). shortcut: a new column must be added here to reach list views.
const LIST_COLUMNS = "_id,_creationTime,address,ward,price,area,landSize,buildYear,source,status,url,description,rooms,layout,station,stationName,walkMinutes,walkingMinutes,mlitBenchmark,score,latitude,longitude,title,images,buildingCoverageRatio,floorAreaRatio,propertyType,roadWidth,frontage,zoning,pdfUrl,yield,structure,structureType,totalUnits,postedAt,postedDateKind,isNew,dealType,rent,managementFee,deposit,keyMoney,petsAllowed,emailFrom,emailReceivedAt,emailSubject,floor,elevators,previousPrice,initialPrice,priceDropPct,priceDropped,priceChangedAt,lastSeenAt,userId,dealScore,dealScoredAt";

listingsRouter.post("/by-ids", route(async (req) => {
  const ids: string[] = Array.isArray(req.body?.ids) ? req.body.ids : [];
  if (ids.length === 0) return [];
  const rows = req.body?.slim
    ? ((await db.selectIn("listings", LIST_COLUMNS, "_id", ids)) as Doc[])
    : await db.getMany("listings", ids);
  return attachDealScoreFallback(rows.filter(visibleTo(req)));
}));

listingsRouter.get("/by-url", route(async (req) => {
  const url = typeof req.query.url === "string" ? req.query.url : "";
  if (!url) throw new Error("url is required");
  const row = await db.first("listings", { where: { url } });
  return visibleTo(req)(row) ? attachDealScoreFallback([row])[0] : null;
}));

listingsRouter.get("/:id", route(async (req) => {
  const row = await db.get("listings", req.params.id);
  return visibleTo(req)(row) ? attachDealScoreFallback([row])[0] : null;
}));

listingsRouter.post("/", route(async (req) => {
  requireUserId(req);
  const fields: Record<string, any> = {};
  for (const k of LISTING_FIELDS) if (req.body?.[k] !== undefined) fields[k] = req.body[k];

  // Idempotent: skip if same address+price exists (area varies between agents).
  if (fields.address && fields.price) {
    const existing = await db.first("listings", {
      where: { address: fields.address, price: fields.price },
      columns: "_id",
    });
    if (existing) return existing._id;
  }
  return db.insert("listings", {
    ...fields,
    status: fields.status || "new",
    source: fields.source || "manual",
  });
}));

listingsRouter.patch("/:id", route(async (req) => {
  requireUserId(req);
  const fields: Record<string, any> = {};
  for (const k of LISTING_FIELDS) if (req.body?.[k] !== undefined) fields[k] = req.body[k];
  await db.patch("listings", req.params.id, fields);
  return { ok: true };
}));

listingsRouter.delete("/:id", route(async (req) => {
  requireUserId(req);
  await db.delete("listings", req.params.id);
  return { ok: true };
}));
