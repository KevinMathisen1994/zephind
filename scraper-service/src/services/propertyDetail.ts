/**
 * Detail page specification extractor.
 *
 * Scans detail pages for property specifications that are rarely or incompletely
 * provided on search result cards:
 *   - 所在階 / 階数 (`floor`)
 *   - エレベーター基数 (`elevators`)
 *   - 建物構造 (`structure`, `structureType`)
 *   - 総戸数 (`totalUnits`)
 *   - 前面道路幅員 (`roadWidth`)
 *   - 間口 (`frontage`)
 *   - 築年月 (`buildYear`)
 *   - 建ぺい率・容積率 (`buildingCoverageRatio`, `floorAreaRatio`)
 *   - 掲載日 (`postedAt`, `postedDateKind`)
 *
 * Scans standard Japanese real estate table labels across SUUMO, HOME'S, Rakuten,
 * Kenbiya, Hatomark, Nomu, etc.
 */
import { logger } from "../logger";
import {
  type PostedDateKind,
  type PostedDateResult,
  pickPostedDate,
  parseJapaneseDate,
} from "./postedDate";

export interface ListingDetailEnrichment extends PostedDateResult {
  floor?: number;
  elevators?: number;
  structure?: string;
  structureType?: string;
  totalUnits?: number;
  roadWidth?: number;
  frontage?: number;
  buildYear?: number;
  buildingCoverageRatio?: number;
  floorAreaRatio?: number;
}

export type ScanHit = {
  label: string;
  inline: string;
  sibling: string;
  parent: string;
};

// All specification labels across portals
export const SPEC_LABELS = [
  // Dates
  "情報公開日", "情報提供日", "情報登録日", "掲載日", "登録日", "公開日",
  "情報更新日", "更新日", "情報更新",
  // Floor
  "所在階", "階数", "階建/階", "階建て/階", "所在階/階数",
  // Elevators
  "エレベーター", "エレベータ", "EV",
  // Structure
  "建物構造", "構造・階建て", "構造", "造り",
  // Units
  "総戸数", "総戸数（販売戸数）", "全戸数", "戸数",
  // Road & Frontage
  "前面道路", "接道状況", "接道", "道路幅員", "接道方位・幅員", "間口", "接面",
  // Build year
  "築年月", "建築年月", "完成時期", "建築時期", "完成時期（築年月）",
  // BCR / FAR
  "建ぺい率・容積率", "建ぺい率/容積率", "建ぺい率", "容積率", "建蔽率", "建ペい率",
  // Equipment / facilities
  "設備", "特徴・設備", "設備・条件", "条件・設備",
];

export const DETAIL_SCAN_BODY = `
  var LABELS = ${JSON.stringify(SPEC_LABELS)};
  var txt = function (e) { return ((e && e.textContent) || "").replace(/\\s+/g, " ").trim(); };
  var out = [];

  var all = Array.prototype.slice.call(document.querySelectorAll("th, td, dt, dd, span, p, div, li, time"));
  for (var i = 0; i < all.length && out.length < 80; i++) {
    var el = all[i];
    if (el.children.length > 1) continue;
    var t = txt(el);
    if (!t || t.length > 80) continue;

    for (var j = 0; j < LABELS.length; j++) {
      var label = LABELS[j];
      if (t.indexOf(label) === -1) continue;
      var inline = t.slice(t.indexOf(label) + label.length);
      var sib = el.nextElementSibling ? txt(el.nextElementSibling) : "";
      var parent = el.parentElement ? txt(el.parentElement) : "";
      out.push({ label: label, inline: inline, sibling: sib, parent: parent });
      break;
    }
  }
  return JSON.stringify(out);
`;

/** Parses floor number (e.g. 1階 -> 1, 3階/10階建 -> 3, B1階 -> -1). */
export function parseFloor(text: string): number | undefined {
  if (!text) return undefined;
  const s = text.replace(/\s+/g, "");

  // Basement: 地下2階, B1階
  const bMatch = s.match(/(?:地下|B)(\d+)階?/);
  if (bMatch) return -parseInt(bMatch[1], 10);

  // "3階部分" or "3階/14階建" or "所在階:3階"
  const m1 = s.match(/(?:所在階[:：]?)?(\d+)階(?:部分|\s*[/／]|\s*$)/);
  if (m1) return parseInt(m1[1], 10);

  // Bare number + 階 (between 1 and 99)
  const m2 = s.match(/(\d{1,2})階/);
  if (m2) return parseInt(m2[1], 10);

  // Bare number + F (e.g. "3F")
  const m3 = s.match(/(?:^|[^\d])(\d{1,2})F(?:[^\d]|$)/i);
  if (m3) return parseInt(m3[1], 10);

  return undefined;
}

/** Parses elevator count or presence. */
export function parseElevators(text: string): number | undefined {
  if (!text) return undefined;
  const s = text.replace(/\s+/g, "");

  // Explicit count: 2基, EV2基, エレベーター有(2基), エレベーター2基以上
  const mCount = s.match(/(\d+)\s*基/);
  if (mCount) return parseInt(mCount[1], 10);

  // Negative: エレベーター無, なし
  if (/(?:エレベーター|エレベータ|EV)\s*(?:無|なし)/i.test(s)) return 0;

  // Positive: エレベーター有, あり, 完備, 設置, or under equipment header
  if (/(?:エレベーター|エレベータ|EV)/i.test(s)) {
    return 1;
  }

  return undefined;
}

/** Parses and normalizes structure string (e.g. 鉄筋コンクリート造 -> RC). */
export function parseStructure(text: string): { structure: string; structureType: string } | undefined {
  if (!text) return undefined;
  // NFKC folds full-width ＲＣ／ＳＲＣ into ASCII before matching.
  const s = text.normalize("NFKC").replace(/\s+/g, "").toUpperCase();

  if (s.includes("鉄骨鉄筋") || s.includes("SRC")) {
    return { structure: "鉄骨鉄筋コンクリート造", structureType: "SRC" };
  }
  if (s.includes("鉄筋コンクリート") || s.includes("RC")) {
    return { structure: "鉄筋コンクリート造", structureType: "RC" };
  }
  if (s.includes("軽量鉄骨")) {
    return { structure: "軽量鉄骨造", structureType: "軽量鉄骨" };
  }
  // Broker emails abbreviate as "S3F", "S", "W2F" (structure + floors).
  if (s.includes("鉄骨") || s.includes("S造") || /^S(?![A-Z])/.test(s)) {
    return { structure: "鉄骨造", structureType: "S" };
  }
  if (s.includes("木造") || s.includes("W造") || /^W(?![A-Z])/.test(s)) {
    return { structure: "木造", structureType: "木造" };
  }
  if (s.includes("ALC")) {
    return { structure: "ALC造", structureType: "ALC" };
  }
  return undefined;
}

/** Parses total units count (e.g. 54戸 -> 54). */
export function parseTotalUnits(text: string): number | undefined {
  if (!text) return undefined;
  const m = text.match(/(\d+)\s*戸/);
  if (m) {
    const num = parseInt(m[1], 10);
    if (num > 0 && num < 10000) return num;
  }
  return undefined;
}

/** Parses road width in meters (e.g. 幅員6.0m, 公道 北 8m, 公道 北側 6.0m -> 6.0 / 8.0). */
export function parseRoadWidth(text: string): number | undefined {
  if (!text) return undefined;
  const s = text.replace(/\s+/g, " ");

  // 1. Explicit width indicator: 幅員 6.0m, 幅: 4m
  const m1 = s.match(/(?:幅員|幅)\s*[:：]?\s*([0-9.]+)\s*m/);
  if (m1) return parseFloat(m1[1]);

  // 2. Road type before or after: 公道...6.0m, 6.0m公道
  const m2 = s.match(/(?:公道|私道|道路).*?([0-9.]+)\s*m/);
  if (m2) return parseFloat(m2[1]);

  const m3 = s.match(/([0-9.]+)\s*m\s*(?:公道|私道|道路)/);
  if (m3) return parseFloat(m3[1]);

  // 3. Fallback: bare [0-9.]+m under a road header
  const m4 = s.match(/([0-9.]+)\s*m/);
  if (m4) return parseFloat(m4[1]);

  return undefined;
}

/** Parses frontage in meters (e.g. 間口 8.5m, 接面 10m, 7.5m -> 8.5 / 10.0 / 7.5). */
export function parseFrontage(text: string, allowBareMeters: boolean = false): number | undefined {
  if (!text) return undefined;
  const m1 = text.match(/(?:間口|接面|接面長さ)\s*[:：]?\s*([0-9.]+)\s*m/);
  if (m1) return parseFloat(m1[1]);
  if (allowBareMeters) {
    const m2 = text.match(/([0-9.]+)\s*m/);
    if (m2) return parseFloat(m2[1]);
  }
  return undefined;
}

/** Parses build year (e.g. 2018年, 令和2年, 平成15年, 昭和58年, 新築). */
export function parseBuildYear(text: string): number | undefined {
  if (!text) return undefined;
  if (text.includes("新築")) return new Date().getFullYear();

  const gregorian = text.match(/(20\d{2}|19\d{2})年/);
  if (gregorian) return parseInt(gregorian[1], 10);

  const reiwa = text.match(/令和(\d+)年/);
  if (reiwa) return 2018 + parseInt(reiwa[1], 10);

  const heisei = text.match(/平成(\d+)年/);
  if (heisei) return 1988 + parseInt(heisei[1], 10);

  const showa = text.match(/昭和(\d+)年/);
  if (showa) return 1925 + parseInt(showa[1], 10);

  return undefined;
}

/**
 * Parses 建ぺい率/容積率. A cell like 「80%・60%」 lists two zones of the SAME ratio, so each label's
 * own value wins; a combined label (「建ぺい率／容積率 60%／200%」) is read as two "/"-separated groups.
 */
export function parseBcrFar(input: string): { bcr?: number; far?: number } {
  if (!input) return {};
  // NFKC: sites write 建ペい率 (katakana), full-width ％／ and digits.
  const text = input.normalize("NFKC");
  const BCR = /建(?:[ぺペへ]い|蔽)率/;
  const lead = (s: string) => s.match(/^[\s:/]*(\d+(?:\.\d+)?)/)?.[1];
  const nums = (s: string) => {
    const pct = [...s.matchAll(/(\d+(?:\.\d+)?)\s*%/g)].map((m) => parseFloat(m[1]));
    return pct.length ? pct : [...s.matchAll(/(\d+(?:\.\d+)?)/g)].map((m) => parseFloat(m[1]));
  };
  const bm = text.match(BCR);
  const bi = bm?.index ?? -1;
  const fi = text.indexOf("容積率");
  // In a joined label (「建ぺい率・容積率 60%…」) the number after 容積率 is not 容積率's own value.
  const joined = /建(?:[ぺペへ]い|蔽)率\s*[・/]\s*容積率|容積率\s*[・/]\s*建(?:[ぺペへ]い|蔽)率/.test(text);
  const bcrLead = bi >= 0 && !joined ? lead(text.slice(bi + bm![0].length)) : undefined;
  const farLead = fi >= 0 && !joined ? lead(text.slice(fi + 3)) : undefined;

  let bcr: number | undefined;
  let far: number | undefined;
  if (bcrLead && farLead) {
    bcr = parseFloat(bcrLead);
    far = parseFloat(farLead);
  } else {
    // Values after the first label (or the whole text), labels removed.
    const start = [bi, fi].filter((i) => i >= 0);
    const body = text.slice(start.length ? Math.min(...start) : 0).replace(BCR, " ").replace("容積率", " ");
    const groups = body.split(/[/、,]/).map(nums).filter((g) => g.length > 0);
    if (groups.length >= 2) {
      [bcr, far] = [groups[0][0], groups[1][0]];
    } else if (groups.length === 1 && !bcrLead && !farLead) {
      const g = groups[0];
      if (bi >= 0 && fi < 0) bcr = g[0];
      else if (fi >= 0 && bi < 0) far = g[0];
      // 「60%・200%」 is a pair; 「80%・60%」 (falling) is two zones, and 「50（60・70）％」 lists relaxations.
      else if (g.length >= 2 && g[1] > g[0] && (body.match(/%/g) ?? []).length >= 2) [bcr, far] = [g[0], g[1]];
      else bcr = g[0];
    }
    // 「容積率／建ぺい率 200%／60%」: groups came in the label order.
    if (fi >= 0 && bi > fi && bcr != null && far != null) [bcr, far] = [far, bcr];
    // A value right after its own label beats the group guess (「STAGE1：60%、STAGE2：70%、容積率：150%」).
    if (bcrLead) bcr = parseFloat(bcrLead);
    if (farLead) far = parseFloat(farLead);
  }
  // 建ぺい率 can't exceed 100%: a site with swapped labels (楽天 「建ぺい率200%」).
  if (bcr != null && far != null && bcr > 100 && far <= 100) [bcr, far] = [far, bcr];
  return {
    bcr: bcr != null && bcr >= 10 && bcr <= 100 ? bcr : undefined,
    far: far != null && far >= 30 && far <= 1500 ? far : undefined,
  };
}

/** Extracts all available details from page scan hits. */
export function extractDetailsFromHits(hits: ScanHit[], now: Date = new Date()): ListingDetailEnrichment {
  const result: ListingDetailEnrichment = {};

  // 1. Date
  const dateRes = pickPostedDate(hits, now);
  if (dateRes.postedAt != null) {
    result.postedAt = dateRes.postedAt;
    result.postedDateKind = dateRes.postedDateKind;
    result.raw = dateRes.raw;
  }

  // 2. Specifications
  for (const hit of hits) {
    const val = (hit.inline || hit.sibling || hit.parent).trim();
    if (!val) continue;

    // Floor
    if (result.floor == null && ["所在階", "階数", "階建/階", "階建て/階", "所在階/階数"].includes(hit.label)) {
      result.floor = parseFloor(hit.inline || hit.sibling) ?? parseFloor(hit.parent);
    }

    // Elevators
    if (result.elevators == null && ["エレベーター", "エレベータ", "EV"].includes(hit.label)) {
      result.elevators = parseElevators(hit.label + " " + val);
    } else if (result.elevators == null && ["設備", "特徴・設備", "設備・条件"].includes(hit.label)) {
      if (val.includes("エレベーター") || val.includes("エレベータ") || val.includes("EV")) {
        result.elevators = parseElevators(val);
      }
    }

    // Structure
    if (!result.structure && ["建物構造", "構造・階建て", "構造", "造り"].includes(hit.label)) {
      const s = parseStructure(val);
      if (s) {
        result.structure = s.structure;
        result.structureType = s.structureType;
      }
    }

    // Total units
    if (result.totalUnits == null && ["総戸数", "総戸数（販売戸数）", "全戸数", "戸数"].includes(hit.label)) {
      result.totalUnits = parseTotalUnits(val);
    }

    // Road width
    if (result.roadWidth == null && ["前面道路", "接道状況", "接道", "道路幅員", "接道方位・幅員"].includes(hit.label)) {
      result.roadWidth = parseRoadWidth(val);
    }

    // Frontage
    if (result.frontage == null && ["間口", "接面"].includes(hit.label)) {
      result.frontage = parseFrontage(val, true);
    } else if (result.frontage == null && ["接道状況", "前面道路", "接道"].includes(hit.label)) {
      result.frontage = parseFrontage(val, false);
    }

    // Build year
    if (result.buildYear == null && ["築年月", "建築年月", "完成時期", "建築時期", "完成時期（築年月）"].includes(hit.label)) {
      result.buildYear = parseBuildYear(val);
    }

    // BCR & FAR
    if ((result.buildingCoverageRatio == null || result.floorAreaRatio == null) && /建(?:[ぺペ]い|蔽)率|容積率/.test(hit.label)) {
      // Values come bare ("60%" in the next cell), so the label is put back in front for parseBcrFar.
      for (const v of [hit.inline, hit.sibling, hit.parent]) {
        const { bcr, far } = parseBcrFar(`${hit.label}${v ?? ""}`);
        if (result.buildingCoverageRatio == null && bcr != null) result.buildingCoverageRatio = bcr;
        if (result.floorAreaRatio == null && far != null) result.floorAreaRatio = far;
        if (bcr != null || far != null) break;
      }
    }
  }

  return result;
}

/** Reads all specification fields off ONE already-loaded detail page. */
export async function readDetailsFromPage(
  page: any,
  now: Date = new Date(),
): Promise<ListingDetailEnrichment> {
  try {
    const raw = (await page.evaluate(new Function(DETAIL_SCAN_BODY))) as string;
    const hits = JSON.parse(raw) as ScanHit[];
    return extractDetailsFromHits(hits, now);
  } catch (err) {
    logger.debug(`[readDetailsFromPage] parse failed: ${err}`);
    return {};
  }
}

/**
 * Visits a batch of URLs sequentially and enriches them with detail specifications.
 */
export async function fetchListingDetails(
  page: any,
  urls: string[],
  opts: { source: string; limit: number; delayMs?: number; timeoutMs?: number },
): Promise<{ details: Map<string, ListingDetailEnrichment>; attempted: number; skipped: number }> {
  const details = new Map<string, ListingDetailEnrichment>();
  const limit = Math.max(0, opts.limit);
  const targets = urls.slice(0, limit);
  const skipped = urls.length - targets.length;

  if (skipped > 0) {
    logger.warn(
      `[${opts.source}] 詳細取得: ${urls.length} listings but limit is ${limit} — ` +
        `${skipped} will keep card data only`,
    );
  }

  let enrichedCount = 0;
  for (const url of targets) {
    try {
      try {
        await page.goto(url, {
          waitUntil: "domcontentloaded",
          timeout: opts.timeoutMs ?? 25000,
        });
      } catch {
        await page.goto(url, {
          waitUntil: "networkidle2",
          timeout: (opts.timeoutMs ?? 25000) + 15000,
        });
      }

      const res = await readDetailsFromPage(page);
      if (Object.keys(res).length > 0) {
        details.set(url, res);
        enrichedCount++;
      }
    } catch {
      // Don't fail the whole batch for one unreachable page
    }
    if (opts.delayMs) await new Promise((r) => setTimeout(r, opts.delayMs));
  }

  logger.info(
    `[${opts.source}] 詳細取得: ${enrichedCount}/${targets.length} detail page(s) successfully enriched`,
  );
  return { details, attempted: targets.length, skipped };
}
