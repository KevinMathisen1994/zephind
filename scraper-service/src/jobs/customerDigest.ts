/**
 * 顧客向け毎日の新着物件紹介メール (HTML + text body, NO PDF).
 *
 * Sent daily at 08:00 JST alongside the broker digest (.github/workflows/daily-digest.yml)
 * for every order that has a linked customer (with email) and `sendCustomerEmail = true`.
 *
 * Anti-circumvention (抜かれ防止):
 * - NEVER includes listing URLs, Zephind links, or portal/source names.
 * - NEVER includes building names (`title`).
 * - Masks exact addresses down to ward + broad area (strips chome, lot numbers, building names).
 */
import { db } from "../db";
import { logger } from "../logger";
import { formatPriceText, sendEmail } from "../services/alertNotifier";
import { getOrCreateShareToken } from "../api/inquiries";

const DAY_MS = 24 * 60 * 60 * 1000;
const JST_MS = 9 * 60 * 60 * 1000;
const jstDay = (ms: number) => new Date(ms + JST_MS).toISOString().slice(0, 10).replace(/-/g, "/");
const MAX_MATCHES_PER_ORDER = 500;
// Deliberately omit `title`, `url`, and `source` so they can never leak into customer emails.
const SAFE_LISTING_COLS =
  "_id,price,rent,address,ward,area,landSize,layout,station,walkMinutes,propertyType,buildYear,structure,yield,dealType";

export interface CustomerSafeListing {
  id: string;
  price?: number | null;
  rent?: number | null;
  address?: string | null;
  ward?: string | null;
  area?: number | null;
  landSize?: number | null;
  layout?: string | null;
  station?: string | null;
  walkMinutes?: number | null;
  propertyType?: string | null;
  buildYear?: number | null;
  structure?: string | null;
  yield?: number | null;
  dealType?: string | null;
  /** Anonymized Zephinder property page URL (/p/:token) — never a portal URL. */
  shareUrl?: string;
}

export interface CustomerDigestGroup {
  orderId: string;
  orderName: string;
  listings: CustomerSafeListing[];
}

const esc = (v: unknown) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/**
 * Masks an address down to ward + town + chome (○丁目) so the customer knows the
 * neighborhood without seeing the exact lot number or building name.
 * e.g. "東京都千代田区麹町4丁目12-3 〇〇ビル" -> "千代田区 麹町4丁目"
 *      "東京都世田谷区成城6-14-2" -> "世田谷区 成城6丁目"
 *      "東京都港区南麻布" -> "港区 南麻布エリア"
 *      "港区" -> "港区"
 */
export function maskAddressForCustomer(address?: string | null, ward?: string | null): string {
  const cleanWard = (ward || "").trim();
  const raw = (address || "")
    .replace(/[\u3000\s]+/g, " ")
    .trim();

  if (!raw) return cleanWard || "東京都内";

  // Remove leading prefecture
  const withoutPref = raw.replace(/^(東京都|神奈川県|埼玉県|千葉県|北海道|京都府|大阪府|.{2,3}県)/, "").trim();

  // Extract ward/city if not passed
  const wardMatch = withoutPref.match(/^([^市区町村]+[市区町村])/);
  const resolvedWard = cleanWard || (wardMatch ? wardMatch[1] : "");

  let rest = withoutPref;
  if (resolvedWard && rest.startsWith(resolvedWard)) {
    rest = rest.slice(resolvedWard.length).trim();
  } else if (wardMatch) {
    rest = rest.slice(wardMatch[1].length).trim();
  }

  // Normalize full-width digits to half-width for consistent display
  const norm = rest.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));

  // Case 1: explicit "町名 + N丁目" (keep up to 丁目, strip lot/building after)
  const chomeMatch = norm.match(/^([^\d\s\-－ー]+?)([0-9一二三四五六七八九十]+丁目)/);
  if (chomeMatch) {
    const townChome = `${chomeMatch[1].trim()}${chomeMatch[2]}`;
    if (resolvedWard && townChome.length <= 16) return `${resolvedWard} ${townChome}`;
  }

  // Case 2: "町名 + N-M-K" (hyphenated banchi -> keep first number as N丁目)
  const hyphenMatch = norm.match(/^([^\d\s\-－ー]+?)([0-9]{1,2})[\-－ー][0-9]/);
  if (hyphenMatch) {
    const townChome = `${hyphenMatch[1].trim()}${hyphenMatch[2]}丁目`;
    if (resolvedWard && townChome.length <= 16) return `${resolvedWard} ${townChome}`;
  }

  // Case 3: town name only (no chome/number)
  const town = norm
    .replace(/[0-9].*$/, "")
    .replace(/\s.*$/, "")
    .replace(/[番地号\-－ー].*$/, "")
    .trim();

  if (resolvedWard && town && town.length <= 12) {
    return `${resolvedWard} ${town}エリア`;
  }
  return resolvedWard || "東京都内";
}

function formatPriceForCustomer(l: CustomerSafeListing): string {
  if (l.dealType === "rent" && l.rent && l.rent > 0) {
    return `賃料 ${l.rent.toLocaleString()}万円/月`;
  }
  if (l.price && l.price > 0) {
    return formatPriceText(l.price);
  }
  return "価格要相談";
}

function formatSizeForCustomer(l: CustomerSafeListing): string {
  const layout = l.layout && !/面積/.test(l.layout) ? l.layout : "";
  const parts = [
    l.area ? `専有/延床 ${l.area}㎡` : "",
    l.landSize ? `土地 ${l.landSize}㎡` : "",
    layout,
  ].filter(Boolean);
  return parts.join(" / ") || "—";
}

function formatAccessForCustomer(l: CustomerSafeListing): string {
  const st = (l.station || "").trim();
  if (!st) return "—";
  if (l.walkMinutes != null && !st.includes("徒歩")) {
    return `${st} 徒歩${l.walkMinutes}分`;
  }
  return st;
}

function formatBuildingForCustomer(l: CustomerSafeListing): string {
  const parts = [
    l.buildYear ? `${l.buildYear}年築` : "",
    l.structure ? l.structure : "",
  ].filter(Boolean);
  return parts.join(" / ") || "—";
}

/**
 * Renders an anonymized HTML + plain-text email body for a customer.
 * Contains NO URLs, NO building names, NO portal names, and NO exact street addresses.
 */
export function renderCustomerDigestEmail(params: {
  customerName: string;
  groups: CustomerDigestGroup[];
  day: string;
}): { subject: string; text: string; html: string } {
  const { customerName, groups, day } = params;
  const total = groups.reduce((n, g) => n + g.listings.length, 0);
  const greeting = customerName ? `${customerName}様` : "お客様";
  const subject = `【新着物件のご案内】${day}（${total}件）`;

  let globalIndex = 0;

  // Plain-text version
  const textLines: string[] = [
    `${greeting}`,
    "",
    `いつもお世話になっております。`,
    `ご希望条件に合致する本日の新着物件（${total}件）をご案内いたします。`,
    "",
  ];

  const htmlSections: string[] = [];

  for (const g of groups) {
    if (groups.length > 1) {
      textLines.push(`■ ${g.orderName}（${g.listings.length}件）`);
    }

    const htmlCards: string[] = [];

    for (const l of g.listings) {
      globalIndex++;
      const typeLabel = l.propertyType || "物件";
      const areaLabel = maskAddressForCustomer(l.address, l.ward);
      const priceLabel = formatPriceForCustomer(l);
      const accessLabel = formatAccessForCustomer(l);
      const sizeLabel = formatSizeForCustomer(l);
      const buildingLabel = formatBuildingForCustomer(l);
      const yieldLabel = l.yield != null && l.yield > 0 ? `${l.yield}%` : "";

      textLines.push(`────────────────────────`);
      textLines.push(`【物件 ${globalIndex}】${typeLabel}`);
      textLines.push(`価格: ${priceLabel}${yieldLabel ? `（想定利回り ${yieldLabel}）` : ""}`);
      textLines.push(`エリア: ${areaLabel}`);
      if (accessLabel !== "—") textLines.push(`交通: ${accessLabel}`);
      if (sizeLabel !== "—") textLines.push(`面積・間取り: ${sizeLabel}`);
      if (buildingLabel !== "—") textLines.push(`築年・構造: ${buildingLabel}`);
      if (l.shareUrl) textLines.push(`詳細・お問い合わせ: ${l.shareUrl}`);
      textLines.push("");

      htmlCards.push(`
        <div style="border:1px solid #e2e8f0;border-radius:10px;padding:14px 16px;margin-bottom:12px;background:#ffffff;">
          <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:8px;border-bottom:1px solid #f1f5f9;padding-bottom:6px;">
            <span style="font-size:13px;font-weight:700;color:#1e3a2f;">物件 ${globalIndex} ｜ ${esc(typeLabel)}</span>
            <span style="font-size:16px;font-weight:700;color:#0f172a;">${esc(priceLabel)}${yieldLabel ? ` <span style="font-size:12px;font-weight:700;color:#047857;">(利回り ${esc(yieldLabel)})</span>` : ""}</span>
          </div>
          <table style="width:100%;border-collapse:collapse;font-size:13px;color:#334155;">
            <tr><td style="padding:3px 0;width:96px;color:#64748b;">エリア</td><td style="padding:3px 0;font-weight:600;">${esc(areaLabel)}</td></tr>
            ${accessLabel !== "—" ? `<tr><td style="padding:3px 0;color:#64748b;">最寄駅</td><td style="padding:3px 0;">${esc(accessLabel)}</td></tr>` : ""}
            ${sizeLabel !== "—" ? `<tr><td style="padding:3px 0;color:#64748b;">面積・間取り</td><td style="padding:3px 0;">${esc(sizeLabel)}</td></tr>` : ""}
            ${buildingLabel !== "—" ? `<tr><td style="padding:3px 0;color:#64748b;">築年・構造</td><td style="padding:3px 0;">${esc(buildingLabel)}</td></tr>` : ""}
          </table>
          ${l.shareUrl ? `<div style="margin-top:12px;padding-top:10px;border-top:1px solid #f1f5f9;text-align:right;"><a href="${esc(l.shareUrl)}" style="display:inline-block;padding:8px 16px;border-radius:8px;background:#2f6f43;color:#ffffff;font-size:12.5px;font-weight:700;text-decoration:none;">詳細を見る・興味ありを伝える →</a></div>` : ""}
        </div>
      `);
    }

    htmlSections.push(`
      ${groups.length > 1 ? `<h2 style="font-size:14px;color:#1e3a2f;margin:18px 0 10px;padding-bottom:4px;border-bottom:2px solid #2f6f43;">${esc(g.orderName)}（${g.listings.length}件）</h2>` : ""}
      ${htmlCards.join("")}
    `);
  }

  textLines.push(
    "────────────────────────",
    "気になる物件がございましたら、各物件のリンクより詳細確認・お問い合わせいただけます。",
    "ご興味をお知らせいただければ、担当者より詳細な資料・図面をご案内いたします。",
    "",
    "引き続きよろしくお願いいたします。",
  );

  const html = `<!doctype html>
<html lang="ja">
<body style="margin:0;padding:0;background:#f8fafc;font-family:'Hiragino Sans','Yu Gothic',Meiryo,sans-serif;color:#1e293b;">
  <div style="max-width:640px;margin:0 auto;padding:24px 16px;">
    <div style="background:#ffffff;border-radius:14px;border:1px solid #e2e8f0;padding:24px;">
      <p style="margin:0 0 12px;font-size:15px;font-weight:700;">${esc(greeting)}</p>
      <p style="margin:0 0 18px;font-size:13.5px;line-height:1.7;color:#475569;">
        いつもお世話になっております。<br/>
        ご希望条件に合致する本日の新着物件（<strong>${total}件</strong>）をご案内いたします。
      </p>
      ${htmlSections.join("")}
      <div style="margin-top:20px;padding:14px 16px;background:#f1f5f9;border-radius:10px;font-size:13px;line-height:1.7;color:#334155;">
        気になる物件がございましたら、各物件の<strong>「詳細を見る・興味ありを伝える」</strong>ボタンよりお気軽にお知らせください。<br/>
        担当者より詳細な販売図面・所在地をご案内いたします。
      </div>
    </div>
  </div>
</body>
</html>`;

  return { subject, text: textLines.join("\n"), html };
}

/**
 * Sends today's anonymized match email to every customer whose linked order(s)
 * have `sendCustomerEmail = true` and at least 1 new match since last send.
 */
export async function sendCustomerDailyDigests(now = Date.now()): Promise<number> {
  const { data: rawOrders, error: ordersErr } = await db.raw
    .from("orders")
    .select("_id,userId,name,customerId,sendCustomerEmail,lastCustomerDigestAt")
    .eq("sendCustomerEmail", true)
    .not("customerId", "is", null);

  if (ordersErr) throw new Error(`customer digest orders: ${ordersErr.message}`);
  const orders = (rawOrders ?? []) as Array<{
    _id: string;
    userId: string;
    name?: string;
    customerId: string;
    lastCustomerDigestAt?: number | null;
  }>;
  if (orders.length === 0) return 0;

  const today = jstDay(now);
  const dueOrders = orders.filter(
    (o) => !o.lastCustomerDigestAt || jstDay(o.lastCustomerDigestAt) !== today,
  );
  if (dueOrders.length === 0) return 0;

  // Fetch all referenced customers in one batch
  const customerIds = [...new Set(dueOrders.map((o) => o.customerId))];
  const customers = await db.selectIn("customers", "_id,name,email", "_id", customerIds);
  const customerById = new Map(customers.map((c) => [c._id as string, c as { _id: string; name?: string; email?: string }]));

  // Group orders by customer
  const ordersByCustomer = new Map<string, typeof dueOrders>();
  for (const o of dueOrders) {
    const c = customerById.get(o.customerId);
    if (!c?.email || !c.email.includes("@")) continue;
    const list = ordersByCustomer.get(o.customerId) ?? [];
    list.push(o);
    ordersByCustomer.set(o.customerId, list);
  }

  let sentCount = 0;

  for (const [customerId, custOrders] of ordersByCustomer) {
    const customer = customerById.get(customerId);
    if (!customer?.email) continue;

    try {
      const groups: CustomerDigestGroup[] = [];
      const orderIdsWithMatches: string[] = [];

      for (const order of custOrders) {
        const since = order.lastCustomerDigestAt ?? now - DAY_MS;
        const { data: matches, error: mErr } = await db.raw
          .from("matching")
          .select("listingId,_creationTime,hidden")
          .eq("orderId", order._id)
          .gt("_creationTime", since)
          .order("_creationTime", { ascending: false })
          .limit(MAX_MATCHES_PER_ORDER);

        if (mErr) {
          logger.warn(`[customer-digest] matches query failed for order ${order._id}: ${mErr.message}`);
          continue;
        }
        const visibleMatches = (matches ?? []).filter((m: any) => !m.hidden && m.listingId);
        if (visibleMatches.length === 0) continue;

        const listingIds = [...new Set(visibleMatches.map((m: any) => m.listingId as string))];
        const rawListings = await db.selectIn("listings", SAFE_LISTING_COLS, "_id", listingIds);
        // Listings no scrape has seen for 14 days are likely gone; the app hides them too (api/matching.ts).
        // Read apart from SAFE_LISTING_COLS so `source` never reaches the email.
        const staleIds = new Set(
          (await db.selectIn("listings", "_id,source,lastSeenAt", "_id", listingIds))
            .filter((l: any) => l.source !== "email" && l.lastSeenAt != null && Date.now() - Number(l.lastSeenAt) > 14 * 24 * 60 * 60 * 1000)
            .map((l: any) => l._id as string),
        );
        const byId = new Map(rawListings.filter((l: any) => !staleIds.has(l._id)).map((l: any) => [l._id as string, l]));

        const appUrl = (process.env.APP_URL || "").replace(/\/$/, "");
        const deduped: CustomerSafeListing[] = [];
        const seen = new Set<string>();
        for (const m of visibleMatches) {
          const l = byId.get(m.listingId);
          if (!l) continue;
          const dupKey = l.address && l.price && l.area != null ? `${l.address}|${l.price}|${l.area}` : l._id;
          if (seen.has(dupKey)) continue;
          seen.add(dupKey);
          let shareUrl: string | undefined;
          if (appUrl) {
            const token = await getOrCreateShareToken({
              userId: order.userId,
              customerId: order.customerId,
              orderId: order._id,
              listingId: l._id,
            });
            shareUrl = `${appUrl}/p/${encodeURIComponent(token)}`;
          }
          deduped.push({
            id: l._id,
            price: l.price,
            rent: l.rent,
            address: l.address,
            ward: l.ward,
            area: l.area,
            landSize: l.landSize,
            layout: l.layout,
            station: l.station,
            walkMinutes: l.walkMinutes,
            propertyType: l.propertyType,
            buildYear: l.buildYear,
            structure: l.structure,
            yield: l.yield,
            dealType: l.dealType,
            shareUrl,
          });
        }

        if (deduped.length > 0) {
          groups.push({
            orderId: order._id,
            orderName: order.name || "ご希望条件",
            listings: deduped,
          });
          orderIdsWithMatches.push(order._id);
        }
      }

      // Don't email customers on days with 0 new matches
      if (groups.length === 0) continue;

      const email = renderCustomerDigestEmail({
        customerName: customer.name || "",
        groups,
        day: today,
      });

      const res = await sendEmail({
        to: customer.email.trim(),
        subject: email.subject,
        text: email.text,
        html: email.html,
      });

      if (!res.success) {
        logger.warn(`[customer-digest] failed to send to ${customer.email}: ${res.error}`);
        continue;
      }

      sentCount++;
      for (const oid of orderIdsWithMatches) {
        await db.patch("orders", oid, { lastCustomerDigestAt: now });
      }
    } catch (err) {
      logger.error(`[customer-digest] error for customer ${customerId}: ${(err as Error).message}`);
    }
  }

  return sentCount;
}
