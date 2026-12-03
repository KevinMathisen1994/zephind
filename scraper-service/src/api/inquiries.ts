import crypto from "node:crypto";
import { Router } from "express";
import { db } from "../db";
import { HttpError, requireOwned, requireUserId } from "../auth/authz";
import { route } from "./handler";
import { maskAddressForCustomer } from "../jobs/customerDigest";
import { formatPriceText, sendEmail } from "../services/alertNotifier";
import { logger } from "../logger";

export interface InquiryAttachment {
  id: string;
  filename: string;
  mimeType: string;
  size: number;
  dataUrl: string;
}

export interface InquiryMessage {
  id: string;
  sender: "customer" | "agent";
  body: string;
  createdAt: number;
  attachments?: InquiryAttachment[];
}

const MAX_ATTACHMENTS = 3;
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 5MB per file
const ALLOWED_MIME = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp", "image/gif"]);

function parseAttachments(raw: unknown): { stored: InquiryAttachment[]; emailBuffers: { filename: string; content: Buffer }[] } {
  if (!Array.isArray(raw) || raw.length === 0) return { stored: [], emailBuffers: [] };
  if (raw.length > MAX_ATTACHMENTS) {
    throw new HttpError(400, `添付ファイルは1回につき最大${MAX_ATTACHMENTS}件までです`);
  }
  const stored: InquiryAttachment[] = [];
  const emailBuffers: { filename: string; content: Buffer }[] = [];
  for (const item of raw) {
    const filename = String(item?.filename || "attachment").replace(/[/\\]/g, "_").slice(0, 120);
    const dataUrl = String(item?.dataUrl || "");
    const m = dataUrl.match(/^data:([^;]+);base64,([A-Za-z0-9+/=]+)$/);
    if (!m) throw new HttpError(400, `添付ファイル（${filename}）の形式が不正です`);
    const mimeType = m[1].toLowerCase();
    if (!ALLOWED_MIME.has(mimeType)) {
      throw new HttpError(400, `PDFまたは画像ファイル（JPG/PNG/WebP/GIF）のみ添付できます`);
    }
    const buf = Buffer.from(m[2], "base64");
    if (buf.length > MAX_ATTACHMENT_BYTES) {
      throw new HttpError(400, `ファイル「${filename}」は5MB以下にしてください`);
    }
    stored.push({
      id: crypto.randomUUID(),
      filename,
      mimeType,
      size: buf.length,
      dataUrl,
    });
    emailBuffers.push({ filename, content: buf });
  }
  return { stored, emailBuffers };
}

// Strict allowlist of non-identifying columns returned to customers on /p/:token.
// NEVER includes title, url, source, emailFrom, emailBody, or exact address.
const PUBLIC_SAFE_COLS =
  "_id,price,rent,address,ward,area,landSize,layout,station,walkMinutes,propertyType,buildYear,structure,yield,dealType,floorAreaRatio,buildingCoverageRatio,roadWidth,frontage,zoning,floor,totalUnits,elevators";

/** Creates or reuses an unguessable share token for (customerId, orderId, listingId). */
export async function getOrCreateShareToken(params: {
  userId: string;
  customerId: string;
  orderId: string;
  listingId: string;
}): Promise<string> {
  const { data: existing } = await db.raw
    .from("customerShareLinks")
    .select("token")
    .eq("customerId", params.customerId)
    .eq("orderId", params.orderId)
    .eq("listingId", params.listingId)
    .limit(1)
    .maybeSingle();

  if (existing?.token) return existing.token as string;

  const token = crypto.randomBytes(18).toString("base64url");
  const { error } = await db.raw.from("customerShareLinks").insert({
    token,
    userId: params.userId,
    customerId: params.customerId,
    orderId: params.orderId,
    listingId: params.listingId,
  });

  if (error) {
    // Handle concurrent insert race gracefully
    const { data: retry } = await db.raw
      .from("customerShareLinks")
      .select("token")
      .eq("customerId", params.customerId)
      .eq("orderId", params.orderId)
      .eq("listingId", params.listingId)
      .limit(1)
      .maybeSingle();
    if (retry?.token) return retry.token as string;
    throw new Error(`create share token: ${error.message}`);
  }
  return token;
}

function sanitizeListingForPublic(l: Record<string, any>) {
  const cleanLayout = l.layout && !/面積/.test(String(l.layout)) ? l.layout : null;
  return {
    propertyType: l.propertyType || "物件",
    maskedArea: maskAddressForCustomer(l.address, l.ward),
    ward: l.ward || null,
    station: l.station || null,
    walkMinutes: l.walkMinutes ?? null,
    price: l.price ?? null,
    rent: l.rent ?? null,
    dealType: l.dealType || "buy",
    yield: l.yield ?? null,
    area: l.area ?? null,
    landSize: l.landSize ?? null,
    layout: cleanLayout,
    buildYear: l.buildYear ?? null,
    structure: l.structure || null,
    floorAreaRatio: l.floorAreaRatio ?? null,
    buildingCoverageRatio: l.buildingCoverageRatio ?? null,
    roadWidth: l.roadWidth ?? null,
    frontage: l.frontage ?? null,
    zoning: l.zoning || null,
    floor: l.floor ?? null,
    totalUnits: l.totalUnits ?? null,
    elevator: l.elevators != null ? Number(l.elevators) > 0 : null,
  };
}

/**
 * Public router (no Clerk auth required) — guarded by unguessable share token.
 * Mounted at /api/public
 */
export const publicPropertyRouter = Router();

publicPropertyRouter.get("/property/:token", route(async (req) => {
  const token = String(req.params.token || "").trim();
  if (!token || token.length < 10) throw new HttpError(404, "物件リンクが見つかりません");

  const { data: link, error } = await db.raw
    .from("customerShareLinks")
    .select("*")
    .eq("token", token)
    .maybeSingle();
  if (error || !link) throw new HttpError(404, "物件リンクが見つかりません");

  const { data: listing } = await db.raw
    .from("listings")
    .select(PUBLIC_SAFE_COLS)
    .eq("_id", link.listingId)
    .maybeSingle();
  if (!listing) throw new HttpError(404, "この物件は掲載が終了した可能性があります");

  const customer = await db.get("customers", link.customerId);
  const { data: inquiry } = await db.raw
    .from("customerInquiries")
    .select("_id,interested,status,lastMessageAt,messages")
    .eq("shareToken", token)
    .maybeSingle();

  return {
    token,
    customerName: (customer?.name as string) || "",
    listing: sanitizeListingForPublic(listing),
    inquiry: inquiry || null,
  };
}));

publicPropertyRouter.post("/property/:token/interest", route(async (req) => {
  const token = String(req.params.token || "").trim();
  if (!token || token.length < 10) throw new HttpError(404, "物件リンクが見つかりません");

  const { data: link, error } = await db.raw
    .from("customerShareLinks")
    .select("*")
    .eq("token", token)
    .maybeSingle();
  if (error || !link) throw new HttpError(404, "物件リンクが見つかりません");

  const rawMsg = typeof req.body?.message === "string" ? req.body.message.trim() : "";
  const now = Date.now();
  const messageText = rawMsg || "この物件に興味があります。詳細な資料・所在地を教えてください。";

  const newMessage: InquiryMessage = {
    id: crypto.randomUUID(),
    sender: "customer",
    body: messageText,
    createdAt: now,
  };

  const { data: existing } = await db.raw
    .from("customerInquiries")
    .select("*")
    .eq("shareToken", token)
    .maybeSingle();

  if (existing) {
    const messages = [...(Array.isArray(existing.messages) ? existing.messages : []), newMessage];
    await db.patch("customerInquiries", existing._id, {
      interested: true,
      status: "new",
      unreadByAgent: true,
      lastMessageAt: now,
      messages,
    });
    return {
      _id: existing._id,
      interested: true,
      status: "new",
      lastMessageAt: now,
      messages,
    };
  }

  const [customer, order] = await Promise.all([
    db.get("customers", link.customerId),
    db.get("orders", link.orderId),
  ]);

  const id = await db.insert("customerInquiries", {
    userId: link.userId,
    customerId: link.customerId,
    customerName: (customer?.name as string) || "お客様",
    customerEmail: (customer?.email as string) || "",
    orderId: link.orderId,
    orderName: (order?.name as string) || "",
    listingId: link.listingId,
    shareToken: token,
    interested: true,
    status: "new",
    unreadByAgent: true,
    lastMessageAt: now,
    messages: [newMessage],
  });

  return {
    _id: id,
    interested: true,
    status: "new",
    lastMessageAt: now,
    messages: [newMessage],
  };
}));

/**
 * Authenticated broker router — mounted at /api/inquiries
 */
export const inquiriesRouter = Router();

inquiriesRouter.get("/unread-count", route(async (req) => {
  const userId = requireUserId(req);
  const { count, error } = await db.raw
    .from("customerInquiries")
    .select("_id", { count: "exact", head: true })
    .eq("userId", userId)
    .eq("unreadByAgent", true);
  if (error) throw new HttpError(500, error.message);
  return { count: count ?? 0 };
}));

inquiriesRouter.get("/", route(async (req) => {
  const userId = requireUserId(req);
  const { data, error } = await db.raw
    .from("customerInquiries")
    .select("*")
    .eq("userId", userId)
    .order("lastMessageAt", { ascending: false })
    .limit(200);
  if (error) throw new HttpError(500, error.message);

  const rows = (data ?? []) as any[];
  const listingIds = [...new Set(rows.map((r) => r.listingId).filter(Boolean))] as string[];
  const listings = listingIds.length
    ? await db.selectIn(
        "listings",
        "_id,title,address,ward,price,rent,area,landSize,layout,station,walkMinutes,propertyType,buildYear,structure,yield,source,url,dealType",
        "_id",
        listingIds,
      )
    : [];
  const listingById = new Map(listings.map((l: any) => [l._id as string, l]));

  return rows.map((r) => ({
    ...r,
    listing: listingById.get(r.listingId) || null,
  }));
}));

inquiriesRouter.post("/:id/read", route(async (req) => {
  await requireOwned(req, "customerInquiries", req.params.id, "反響");
  await db.patch("customerInquiries", req.params.id, { unreadByAgent: false });
  return { ok: true };
}));

inquiriesRouter.delete("/:id", route(async (req) => {
  await requireOwned(req, "customerInquiries", req.params.id, "反響");
  await db.delete("customerInquiries", req.params.id);
  return { ok: true };
}));

inquiriesRouter.patch("/:id/status", route(async (req) => {
  await requireOwned(req, "customerInquiries", req.params.id, "反響");
  const status = String(req.body?.status || "");
  if (!["new", "replied", "closed"].includes(status)) {
    throw new HttpError(400, "無効なステータスです");
  }
  await db.patch("customerInquiries", req.params.id, { status, unreadByAgent: false });
  return { ok: true };
}));

inquiriesRouter.post("/:id/reply", route(async (req) => {
  const { doc } = await requireOwned(req, "customerInquiries", req.params.id, "反響");
  const rawBody = typeof req.body?.message === "string" ? req.body.message.trim() : "";
  const { stored: attachments, emailBuffers } = parseAttachments(req.body?.attachments);
  if (!rawBody && attachments.length === 0) {
    throw new HttpError(400, "返信メッセージまたは添付ファイルを入力してください");
  }
  const body = rawBody || "資料を添付いたしました。ご確認ください。";

  const now = Date.now();
  const replyMsg: InquiryMessage = {
    id: crypto.randomUUID(),
    sender: "agent",
    body,
    createdAt: now,
    ...(attachments.length > 0 ? { attachments } : {}),
  };

  const messages = [...(Array.isArray(doc.messages) ? doc.messages : []), replyMsg];
  await db.patch("customerInquiries", req.params.id, {
    status: "replied",
    unreadByAgent: false,
    lastMessageAt: now,
    messages,
  });

  // Email the reply to the customer via Resend (with link back to their property thread)
  let emailSent = false;
  let emailError: string | undefined;
  const to = typeof doc.customerEmail === "string" ? doc.customerEmail.trim() : "";
  if (to && to.includes("@")) {
    const listing = doc.listingId ? await db.get("listings", String(doc.listingId)) : null;
    const areaLabel = listing ? maskAddressForCustomer(listing.address as string, listing.ward as string) : "";
    const priceLabel = listing?.price ? formatPriceText(Number(listing.price)) : "";
    const appUrl = (process.env.APP_URL || "").replace(/\/$/, "");
    const threadUrl = appUrl && doc.shareToken ? `${appUrl}/p/${encodeURIComponent(String(doc.shareToken))}` : "";
    const greeting = doc.customerName ? `${doc.customerName}様` : "お客様";

    const subject = `【物件のお問い合わせへのご返信】${areaLabel ? `${areaLabel} ` : ""}${listing?.propertyType || "ご紹介物件"}`;
    const text = [
      greeting,
      "",
      "お問い合わせいただいた物件について、担当者よりご返信がございます。",
      "",
      areaLabel || priceLabel ? `対象物件: ${[listing?.propertyType, areaLabel, priceLabel].filter(Boolean).join(" / ")}` : "",
      "",
      "────────────────────────",
      body,
      "────────────────────────",
      "",
      threadUrl ? `▼ 物件ページ・メッセージ履歴を見る\n${threadUrl}` : "",
    ].filter(Boolean).join("\n");

    const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
    const html = `<!doctype html><html lang="ja"><body style="margin:0;padding:0;background:#f8fafc;font-family:'Hiragino Sans','Yu Gothic',Meiryo,sans-serif;color:#1e293b;">
      <div style="max-width:600px;margin:0 auto;padding:24px 16px;">
        <div style="background:#ffffff;border-radius:14px;border:1px solid #e2e8f0;padding:24px;">
          <p style="margin:0 0 12px;font-size:15px;font-weight:700;">${esc(greeting)}</p>
          <p style="margin:0 0 16px;font-size:13.5px;color:#475569;">お問い合わせいただいた物件について、担当者よりご返信がございます。</p>
          ${areaLabel || priceLabel ? `<div style="margin-bottom:16px;padding:10px 14px;border-radius:10px;background:#f1f5f9;font-size:13px;font-weight:600;color:#1e3a2f;">${esc([listing?.propertyType, areaLabel, priceLabel].filter(Boolean).join(" ｜ "))}</div>` : ""}
          <div style="padding:14px 16px;border-left:3px solid #2f6f43;background:#f8fafc;border-radius:0 10px 10px 0;font-size:14px;line-height:1.75;white-space:pre-wrap;">${esc(body)}</div>
          ${threadUrl ? `<div style="margin-top:20px;text-align:center;"><a href="${esc(threadUrl)}" style="display:inline-block;padding:11px 22px;border-radius:10px;background:#2f6f43;color:#ffffff;font-size:13.5px;font-weight:700;text-decoration:none;">物件ページで返信・詳細を見る</a></div>` : ""}
        </div>
      </div>
    </body></html>`;

    const res = await sendEmail({
      to,
      subject,
      text,
      html,
      attachments: emailBuffers.length > 0 ? emailBuffers : undefined,
    });
    emailSent = res.success;
    emailError = res.error;
    if (!res.success) logger.warn(`[inquiries] reply email failed for ${to}: ${res.error}`);
  }

  return { ok: true, messages, emailSent, emailError };
}));
