/** 非表示 — listings a user removed from their search results, across every order. */
import { Router } from "express";
import { db } from "../db";
import { listOwned, requireUserId } from "../auth/authz";
import { route } from "./handler";

export const hiddenListingsRouter = Router();

hiddenListingsRouter.get("/", route(async (req) => {
  const rows = await listOwned(req, "hiddenListings");
  return rows.map((r) => ({ listingId: r.listingId, dupKey: r.dupKey ?? null }));
}));

/** Sets the state rather than flipping it, so a double click cannot undo itself. */
hiddenListingsRouter.post("/set", route(async (req) => {
  const userId = requireUserId(req);
  const listingId = typeof req.body?.listingId === "string" ? req.body.listingId : "";
  if (!listingId) throw new Error("listingId が必要です");
  const dupKey = typeof req.body?.dupKey === "string" ? req.body.dupKey : undefined;
  if (req.body?.hidden) {
    if (!(await db.first("hiddenListings", { where: { userId, listingId }, columns: "_id" }))) {
      await db.insert("hiddenListings", { userId, listingId, dupKey, hiddenAt: Date.now() });
    }
  } else {
    await db.deleteWhere("hiddenListings", { userId, listingId });
    // A duplicate row hidden through its twin must come back too.
    if (dupKey) await db.deleteWhere("hiddenListings", { userId, dupKey });
  }
  return { hidden: !!req.body?.hidden };
}));
