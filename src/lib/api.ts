/**
 * Endpoint descriptors, shaped like the old convex/_generated/api object so
 * call sites read the same: `useQuery(api.orders.list)`,
 * `useMutation(api.orders.create)`.
 *
 * Each descriptor carries its HTTP method, how to build the path and body from
 * the call's arguments, a cache key, and — for writes — which query keys the
 * write makes stale. Invalidation is explicit here because Convex's reactivity
 * is gone: a mutation that names no key leaves the screen showing old data.
 */
export interface Endpoint<Args = any, Result = any> {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  key: string;
  path: (args: Args) => string;
  body?: (args: Args) => unknown;
  /** Query keys made stale by this write. */
  invalidates?: string[];
  /** Poll interval in ms for reads that must notice out-of-band writes. */
  refetchInterval?: number;
  /** Big reads (an order's matches/listings are ~10MB) that must not re-download on every tab focus; mutations still invalidate them. */
  noFocusRefetch?: boolean;
  /** Phantom, for inference at call sites. */
  __result?: Result;
}

function endpoint<Args = any, Result = any>(e: Endpoint<Args, Result>): Endpoint<Args, Result> {
  return e;
}

const id = (a: any) => encodeURIComponent(a.id);
/** Everything except `id`, which is already in the path. */
const withoutId = (a: any) => {
  const { id: _drop, ...rest } = a ?? {};
  return rest;
};

export const api = {
  orders: {
    // Slow fallback so a scrape started elsewhere (cron, another tab) shows up; Orders polls faster while one runs.
    list: endpoint({ method: "GET", key: "orders", path: () => "/api/orders", refetchInterval: 60_000 }),
    get: endpoint({ method: "GET", key: "orders.get", path: (a) => `/api/orders/${id(a)}` }),
    create: endpoint({
      method: "POST", key: "orders.create", path: () => "/api/orders",
      body: (a) => a, invalidates: ["orders"],
    }),
    update: endpoint({
      method: "PATCH", key: "orders.update", path: (a) => `/api/orders/${id(a)}`,
      body: withoutId, invalidates: ["orders", "orders.get", "matching"],
    }),
    remove: endpoint({
      method: "DELETE", key: "orders.remove", path: (a) => `/api/orders/${id(a)}`,
      // Deleting an order cascades to its matches and to listings no other
      // order references, so both lists go stale with it.
      invalidates: ["orders", "matching", "listings"],
    }),
  },

  customers: {
    list: endpoint({ method: "GET", key: "customers", path: () => "/api/customers" }),
    create: endpoint({
      method: "POST", key: "customers.create", path: () => "/api/customers",
      body: (a) => a, invalidates: ["customers"],
    }),
    update: endpoint({
      method: "PATCH", key: "customers.update", path: (a) => `/api/customers/${id(a)}`,
      body: withoutId, invalidates: ["customers"],
    }),
    remove: endpoint({
      method: "DELETE", key: "customers.remove", path: (a) => `/api/customers/${id(a)}`,
      invalidates: ["customers"],
    }),
  },

  deals: {
    list: endpoint({ method: "GET", key: "deals", path: () => "/api/deals" }),
    create: endpoint({
      method: "POST", key: "deals.create", path: () => "/api/deals",
      body: (a) => a, invalidates: ["deals"],
    }),
    updateStatus: endpoint({
      method: "PATCH", key: "deals.updateStatus", path: (a) => `/api/deals/${id(a)}/status`,
      body: (a) => ({ status: a.status }), invalidates: ["deals"],
    }),
    remove: endpoint({
      method: "DELETE", key: "deals.remove", path: (a) => `/api/deals/${id(a)}`,
      invalidates: ["deals"],
    }),
  },

  listings: {
    list: endpoint({
      method: "GET", key: "listings",
      path: (a) => {
        const p = new URLSearchParams();
        if (a?.ward) p.set("ward", a.ward);
        if (a?.priceMin != null) p.set("priceMin", String(a.priceMin));
        if (a?.priceMax != null) p.set("priceMax", String(a.priceMax));
        if (a?.limit != null) p.set("limit", String(a.limit));
        const qs = p.toString();
        return `/api/listings${qs ? `?${qs}` : ""}`;
      },
    }),
    // POST because a match set can hold hundreds of ids, past any URL length
    // that proxies reliably accept.
    getByIds: endpoint({
      method: "POST", key: "listings.getByIds", path: () => "/api/listings/by-ids",
      body: (a) => ({ ids: a.ids, slim: a.slim }), noFocusRefetch: true,
    }),
    remove: endpoint({
      method: "DELETE", key: "listings.remove", path: (a) => `/api/listings/${id(a)}`,
      invalidates: ["listings", "listings.getByIds"],
    }),
  },

  matching: {
    // Not polled by default (each call is ~1MB, and polling it blew the Supabase egress quota).
    // Orders polls them only while a scrape is running and refetches once when it ends.
    list: endpoint({ method: "GET", key: "matching", path: () => "/api/matching", noFocusRefetch: true }),
    byOrder: endpoint({ method: "GET", key: "matching", path: (a) => `/api/matching/by-order/${encodeURIComponent(a.orderId)}`, noFocusRefetch: true }),
    // Real per-order counts; list returns only the newest 1000 rows.
    summary: endpoint<void, { orderId: string; total: number; new24h: number; high: number; new24hHigh: number }[]>({
      method: "GET", key: "matching", path: () => "/api/matching/summary", refetchInterval: 300_000,
    }),
    byListing: endpoint({ method: "GET", key: "matching", path: (a) => `/api/matching/by-listing/${encodeURIComponent(a.listingId)}` }),
    saveScore: endpoint({
      method: "PATCH", key: "matching.saveScore", path: (a) => `/api/matching/${encodeURIComponent(a.matchId)}/score`,
      body: (a) => ({ score: a.score }), invalidates: ["matching"],
    }),
  },

  hiddenListings: {
    list: endpoint({ method: "GET", key: "hiddenListings", path: () => "/api/hidden-listings" }),
    set: endpoint({
      method: "POST", key: "hiddenListings.set", path: () => "/api/hidden-listings/set",
      body: (a) => a, invalidates: ["hiddenListings"],
    }),
  },
  savedListings: {
    list: endpoint({ method: "GET", key: "savedListings", path: () => "/api/saved-listings" }),
    savedListingIds: endpoint({ method: "GET", key: "savedListings.ids", path: () => "/api/saved-listings/ids" }),
    toggle: endpoint({
      method: "POST", key: "savedListings.toggle", path: () => "/api/saved-listings/toggle",
      body: (a) => a, invalidates: ["savedListings", "savedListings.ids"],
    }),
    setNote: endpoint({
      method: "PATCH", key: "savedListings.setNote", path: (a) => `/api/saved-listings/${id(a)}/note`,
      body: (a) => ({ note: a.note }), invalidates: ["savedListings"],
    }),
    remove: endpoint({
      method: "DELETE", key: "savedListings.remove", path: (a) => `/api/saved-listings/${id(a)}`,
      invalidates: ["savedListings", "savedListings.ids"],
    }),
  },

  emailSettings: {
    get: endpoint({ method: "GET", key: "emailSettings", path: () => "/api/email-settings" }),
    save: endpoint({
      method: "PUT", key: "emailSettings.save", path: () => "/api/email-settings",
      body: (a) => a, invalidates: ["emailSettings"],
    }),
  },

  alertSettings: {
    get: endpoint({ method: "GET", key: "alertSettings", path: () => "/api/alerts/settings" }),
    save: endpoint({
      method: "PUT", key: "alertSettings.save", path: () => "/api/alerts/settings",
      body: (a) => a, invalidates: ["alertSettings"],
    }),
    sendTest: endpoint({
      method: "POST", key: "alertSettings.test", path: () => "/api/alerts/test",
      body: (a) => a,
    }),
    testDigest: endpoint<void, { ok: true; emailAddress: string }>({
      method: "POST", key: "alertSettings.testDigest", path: () => "/api/alerts/test-digest",
    }),
  },

  access: {
    me: endpoint<void, { email: string | null; allowed: boolean; isAdmin: boolean; enforced: boolean }>({
      method: "GET", key: "access.me", path: () => "/api/access/me",
    }),
    list: endpoint({ method: "GET", key: "access.list", path: () => "/api/access/allowlist" }),
    add: endpoint<{ email: string }>({
      method: "POST", key: "access.add", path: () => "/api/access/allowlist",
      body: (a) => a, invalidates: ["access.list", "access.me"],
    }),
    remove: endpoint({
      method: "DELETE", key: "access.remove", path: (a) => `/api/access/allowlist/${id(a)}`,
      invalidates: ["access.list", "access.me"],
    }),
  },

  mcpKeys: {
    list: endpoint({ method: "GET", key: "mcpKeys", path: () => "/api/mcp-keys" }),
    create: endpoint<{ label?: string }, { id: string; key: string }>({
      method: "POST", key: "mcpKeys.create", path: () => "/api/mcp-keys",
      body: (a) => a, invalidates: ["mcpKeys"],
    }),
    remove: endpoint({
      method: "DELETE", key: "mcpKeys.remove", path: (a) => `/api/mcp-keys/${id(a)}`, invalidates: ["mcpKeys"],
    }),
  },

  scraperHealth: {
    list: endpoint({ method: "GET", key: "scraperHealth", path: () => "/api/scraper-health" }),
    record: endpoint({
      method: "POST", key: "scraperHealth.record", path: () => "/api/scraper-health",
      body: (a) => a, invalidates: ["scraperHealth"],
    }),
  },

  evaluate: {
    evaluateListing: endpoint({
      method: "POST", key: "evaluate", path: () => "/api/evaluate",
      body: (a) => a, invalidates: ["matching"],
    }),
    evaluateBatch: endpoint({
      method: "POST", key: "evaluate.batch", path: () => "/api/evaluate/batch",
      body: (a) => a, invalidates: ["matching"],
    }),
  },

  scrapeTrigger: {
    triggerScrape: endpoint({
      method: "POST", key: "scrapeTrigger.trigger", path: () => "/api/scrape-trigger/trigger",
      body: (a) => a, invalidates: ["orders"],
    }),
    getRecentRuns: endpoint({
      method: "GET", key: "scrapeTrigger.runs", path: () => "/api/scrape-trigger/runs",
    }),
    cancelScrape: endpoint({
      method: "POST", key: "scrapeTrigger.cancel", path: () => "/api/scrape-trigger/cancel",
      body: (a) => a, invalidates: ["orders"],
    }),
  },

  // Read-only mailbox connection — a DIFFERENT feature from the removed
  // proposal-SEND integration: it reads broker emails, it never sends.
  mailIngest: {
    startOAuth: endpoint({
      method: "POST", key: "mail.oauthStart", path: () => "/api/mail/oauth/start", body: (a) => a,
    }),
    syncNow: endpoint({
      method: "POST", key: "mail.sync", path: () => "/api/mail/sync",
      body: (a) => a, invalidates: ["matching", "listings", "mail.accounts", "mail.inspect", "mail.inspectDetail"],
    }),
    inspectRecentMail: endpoint({
      method: "POST", key: "mail.inspect", path: () => "/api/mail/inspect", body: (a) => a,
    }),
    inspectMailDetail: endpoint({
      method: "POST", key: "mail.inspectDetail", path: () => "/api/mail/inspect/detail", body: (a) => a,
    }),
    savePdfTexts: endpoint({
      method: "POST", key: "mail.savePdfTexts", path: () => "/api/mail/inspect/pdf-texts", body: (a) => a,
    }),
    matchedEmails: endpoint({ method: "GET", key: "mail.matchedEmails", path: () => "/api/mail/matched-emails" }),
    getAttachmentData: endpoint({
      method: "POST", key: "mail.attachment", path: () => "/api/mail/attachment", body: (a) => a,
    }),
    getEmailDetailsForListing: endpoint({
      method: "GET", key: "mail.listingEmail",
      path: (a) => `/api/mail/listing/${encodeURIComponent(a.listingId)}/email`,
    }),
  },

  mailIngestData: {
    availableProviders: endpoint({ method: "GET", key: "mail.providers", path: () => "/api/mail/providers" }),
    myAccounts: endpoint({ method: "GET", key: "mail.accounts", path: () => "/api/mail/accounts" }),
    disconnect: endpoint({
      method: "DELETE", key: "mail.disconnect", path: (a) => `/api/mail/accounts/${id(a)}`,
      invalidates: ["mail.accounts"],
    }),
    getIngestSettings: endpoint({ method: "GET", key: "mail.settings", path: () => "/api/mail/settings" }),
    saveIngestSettings: endpoint({
      method: "PUT", key: "mail.settings.save", path: () => "/api/mail/settings",
      body: (a) => a, invalidates: ["mail.settings"],
    }),
  },

  blankPdf: {
    detect: endpoint({ method: "POST", key: "blankPdf.detect", path: () => "/api/blank-pdf/detect", body: (a) => a }),
    images: endpoint({ method: "GET", key: "blankPdf.images", path: () => "/api/blank-pdf/images" }),
    addImage: endpoint({
      method: "POST", key: "blankPdf.addImage", path: () => "/api/blank-pdf/images",
      body: (a) => a, invalidates: ["blankPdf.images"],
    }),
    removeImage: endpoint({
      method: "DELETE", key: "blankPdf.removeImage", path: (a) => `/api/blank-pdf/images/${id(a)}`,
      invalidates: ["blankPdf.images"],
    }),
    items: endpoint({ method: "GET", key: "blankPdf.items", path: () => "/api/blank-pdf/items" }),
    addItem: endpoint({
      method: "POST", key: "blankPdf.addItem", path: () => "/api/blank-pdf/items",
      body: (a) => a, invalidates: ["blankPdf.items"],
    }),
    removeItem: endpoint({
      method: "DELETE", key: "blankPdf.removeItem", path: (a) => `/api/blank-pdf/items/${id(a)}`,
      invalidates: ["blankPdf.items"],
    }),
    signatures: endpoint({ method: "GET", key: "blankPdf.signatures", path: () => "/api/blank-pdf/signatures" }),
    addSignature: endpoint({
      method: "POST", key: "blankPdf.addSignature", path: () => "/api/blank-pdf/signatures",
      body: (a) => ({ fields: a.fields }), invalidates: ["blankPdf.signatures"],
    }),
    updateSignature: endpoint({
      method: "PUT", key: "blankPdf.updateSignature", path: (a) => `/api/blank-pdf/signatures/${id(a)}`,
      body: (a) => ({ fields: a.fields }), invalidates: ["blankPdf.signatures"],
    }),
    removeSignature: endpoint({
      method: "DELETE", key: "blankPdf.removeSignature", path: (a) => `/api/blank-pdf/signatures/${id(a)}`,
      invalidates: ["blankPdf.signatures"],
    }),
  },

  proposals: {
    list: endpoint({ method: "GET", key: "proposals", path: () => "/api/proposals" }),
    create: endpoint({
      method: "POST", key: "proposals.create", path: () => "/api/proposals",
      body: (a) => a, invalidates: ["proposals"],
    }),
    remove: endpoint({
      method: "DELETE", key: "proposals.remove", path: (a) => `/api/proposals/${id(a)}`,
      invalidates: ["proposals"],
    }),
  },

  inquiries: {
    list: endpoint({ method: "GET", key: "inquiries", path: () => "/api/inquiries", refetchInterval: 30_000 }),
    unreadCount: endpoint({ method: "GET", key: "inquiries.unreadCount", path: () => "/api/inquiries/unread-count", refetchInterval: 30_000 }),
    markRead: endpoint({
      method: "POST", key: "inquiries.markRead", path: (a) => `/api/inquiries/${id(a)}/read`,
      invalidates: ["inquiries", "inquiries.unreadCount"],
    }),
    reply: endpoint({
      method: "POST", key: "inquiries.reply", path: (a) => `/api/inquiries/${id(a)}/reply`,
      body: (a) => ({ message: a.message, attachments: a.attachments }),
      invalidates: ["inquiries", "inquiries.unreadCount"],
    }),
    updateStatus: endpoint({
      method: "PATCH", key: "inquiries.updateStatus", path: (a) => `/api/inquiries/${id(a)}/status`,
      body: (a) => ({ status: a.status }),
      invalidates: ["inquiries", "inquiries.unreadCount"],
    }),
    remove: endpoint({
      method: "DELETE", key: "inquiries.remove", path: (a) => `/api/inquiries/${id(a)}`,
      invalidates: ["inquiries", "inquiries.unreadCount"],
    }),
  },
};
