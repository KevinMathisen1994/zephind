import puppeteer from "../puppeteerStealth";
import { logger } from "../logger";
import { config } from "../config";
import type { PropertyListing, ScrapeResult } from "../types";


// Was 23 special wards only, so any 市部/郡部/島嶼部 code (e.g. 13206 府中市)
// fell back to printing the raw code as the "ward" in logs — and, more than
// cosmetic, made the address→ward matching loop in extractListings() below
// unable to recognize those municipalities in listing addresses either.
const TOKYO_WARD_MAP: Record<string, string> = {
  "13101": "千代田区", "13102": "中央区", "13103": "港区",
  "13104": "新宿区", "13105": "文京区", "13106": "台東区",
  "13107": "墨田区", "13108": "江東区", "13109": "品川区",
  "13110": "目黒区", "13111": "大田区", "13112": "世田谷区",
  "13113": "渋谷区", "13114": "中野区", "13115": "杉並区",
  "13116": "豊島区", "13117": "北区", "13118": "荒川区",
  "13119": "板橋区", "13120": "練馬区", "13121": "足立区",
  "13122": "葛飾区", "13123": "江戸川区", "13201": "八王子市",
  "13202": "立川市", "13203": "武蔵野市", "13204": "三鷹市",
  "13205": "青梅市", "13206": "府中市", "13207": "昭島市",
  "13208": "調布市", "13209": "町田市", "13210": "小金井市",
  "13211": "小平市", "13212": "日野市", "13213": "東村山市",
  "13214": "国分寺市", "13215": "国立市", "13218": "福生市",
  "13219": "狛江市", "13220": "東大和市", "13221": "清瀬市",
  "13222": "東久留米市", "13223": "武蔵村山市", "13224": "多摩市",
  "13225": "稲城市", "13227": "羽村市", "13228": "あきる野市",
  "13229": "西東京市", "13303": "瑞穂町", "13305": "日の出町",
  "13307": "檜原村", "13308": "奥多摩町", "13361": "大島町",
  "13362": "利島村", "13363": "新島村", "13364": "神津島村",
  "13381": "三宅村", "13382": "御蔵島村", "13401": "八丈町",
  "13402": "青ヶ島村", "13421": "小笠原村",
};

async function extractListings(page: any, pType: string): Promise<PropertyListing[]> {
  const raw = await page.evaluate(new Function("wardMap", "pt", `
    var results = [];
    var items = document.querySelectorAll(".search-result-box.detail-link");

    items.forEach(function(el) {
      // Address
      var addrEl = el.querySelector(".address");
      var address = addrEl ? addrEl.textContent?.trim() || "" : "";
      if (!address) return;

      // Determine ward from address
      var ward = "";
      for (var key in wardMap) {
        var name = wardMap[key];
        if (address.indexOf(name) !== -1) { ward = name; break; }
      }
      if (!ward) {
        var wm = address.match(/(東京都)?(.{2,4}区)/);
        if (wm) ward = wm[2];
      }

      // Price: find row with "価格" title
      var price = null;
      var detailRows = el.querySelectorAll(".room-detail-title");
      detailRows.forEach(function(titleEl) {
        if (titleEl.textContent?.trim() === "価格") {
          var valEl = titleEl.closest(".col")?.querySelector(".room-detail-value");
          if (valEl) {
            var text = valEl.textContent?.trim() || "";
            var cleaned = text.replace(/[\\s,]/g, "");
            var firstPart = cleaned.split(/[~〜-]/)[0];
            var okuMatch = firstPart.match(/([\\d,]+(?:\\.\\d+)?)億/);
            var manMatch = firstPart.match(/([\\d,]+(?:\\.\\d+)?)万/);
            if (okuMatch || manMatch) {
              var oku = okuMatch ? parseFloat(okuMatch[1].replace(/,/g, "")) * 10000 : 0;
              var man = manMatch ? parseFloat(manMatch[1].replace(/,/g, "")) : 0;
              price = oku + man;
            } else {
              var simpleMatch = firstPart.match(/(\\d+(?:\\.\\d+)?)/);
              if (simpleMatch) price = parseFloat(simpleMatch[1]);
            }
          }
        }
      });

      // Land area
      var area = null;
      detailRows.forEach(function(titleEl) {
        if (titleEl.textContent?.trim() === "土地面積") {
          var valEl = titleEl.closest(".col")?.querySelector(".room-detail-value");
          if (valEl) {
            var m = valEl.textContent?.trim().match(/([\\d,.]+)㎡/);
            if (m) area = parseFloat(m[1].replace(/,/g, ""));
          }
        }
      });

      // Building floor area (ビル listings show this instead of/alongside 土地面積)
      var floorArea = null;
      detailRows.forEach(function(titleEl) {
        if (titleEl.textContent?.trim() === "建物延面積") {
          var valEl = titleEl.closest(".col")?.querySelector(".room-detail-value");
          if (valEl) {
            var m = valEl.textContent?.trim().match(/([\\d,.]+)㎡/);
            if (m) floorArea = parseFloat(m[1].replace(/,/g, ""));
          }
        }
      });

      // マンション cards carry 専有面積/築年月/建物構造 instead of 土地面積.
      var exclusiveArea = null;
      var buildYear = null;
      var structure = "";
      detailRows.forEach(function(titleEl) {
        var label = titleEl.textContent?.trim();
        var v = titleEl.closest(".col")?.querySelector(".room-detail-value")?.textContent?.trim() || "";
        if (label === "専有面積") {
          var m = v.match(/([\\d,.]+)㎡/);
          if (m) exclusiveArea = parseFloat(m[1].replace(/,/g, ""));
        } else if (label === "築年月") {
          var y = v.match(/(\\d{4})/);
          if (y) buildYear = parseInt(y[1]);
        } else if (label === "建物構造") {
          structure = v;
        }
      });

      // BCR / FAR from "建・容率"
      var bcr = null;
      var far = null;
      detailRows.forEach(function(titleEl) {
        if (titleEl.textContent?.trim() === "建・容率") {
          var valEl = titleEl.closest(".col")?.querySelector(".room-detail-value");
          if (valEl) {
            var m = valEl.textContent?.trim().match(/([\\d.]+)％[・\\s]*([\\d.]+)％/);
            if (m) { bcr = parseFloat(m[1]); far = parseFloat(m[2]); }
          }
        }
      });

      // Station / walk from traffic section
      var station = "";
      var walkMinutes = null;
      var trafficEl = el.querySelector(".traffic");
      if (trafficEl) {
        var firstLine = trafficEl.querySelector("div");
        if (firstLine) {
          var text = firstLine.textContent?.trim() || "";
          var stM = text.match(/([^\\s]+駅)/);
          if (stM) station = stM[1];
          var wkM = text.match(/徒歩\\s*(\\d+)\\s*分/);
          if (wkM) walkMinutes = parseInt(wkM[1]);
        }
      }

      // Detail URL
      var detailBtn = el.querySelector("a.detail-btn");
      var url = "";
      if (detailBtn) {
        var href = detailBtn.getAttribute("href") || "";
        url = href.startsWith("http") ? href : "https://www.hatomarksite.com" + href;
      }
      // office/other pages mix types; the card's own tag (一棟売アパート, 店舗事務所, ...) is the real one.
      var tagEl = el.querySelector(".room-tag");
      var tag = tagEl ? tagEl.textContent.trim() : "";
      // Office units read like buildings ("ニュー新橋ビル 521"); only units carry a monthly 管理費.
      var isUnit = pt === "ビル" && !/一棟/.test(tag) && /管理費\\s*[\\d,]+円/.test(el.textContent || "");
      var rowType = isUnit ? (tag || "事務所") + "(区分)" : /一棟/.test(tag) ? tag : pt;

      results.push({
        address: address,
        ward: ward,
        price: price || 0,
        // Was defaulting to 0 when neither field parsed. 0 is not "unknown"
        // to hardFilter (landSizeMin/buildingSizeMin skip only on null/
        // undefined, not 0) — a building listing with no 土地面積 row (most
        // of them; they report 建物延面積 instead) was getting hard-rejected
        // by any landSizeMin filter as if its land were confirmed to be 0m².
        area: area || exclusiveArea || floorArea || undefined,
        landSize: area || undefined,
        floorArea: floorArea || undefined,
        buildYear: buildYear ?? undefined,
        structure: structure || undefined,
        source: "hatomark",
        station: station || undefined,
        walkMinutes: walkMinutes ?? undefined,
        buildingCoverageRatio: bcr ?? undefined,
        floorAreaRatio: far ?? undefined,
        url: url || undefined,
        propertyType: rowType,
      });
    });

    return JSON.stringify(results);
  `), TOKYO_WARD_MAP, pType);
  return JSON.parse(raw);
}

export async function scrapeHatomark(areaCode: string, filterTypes?: string[], dealType?: "buy" | "rent"): Promise<ScrapeResult> {
  // Rental support not yet wired up for this site — return empty rather
  // than silently mislabeling a for-sale listing as a rental one. Remove
  // this guard once this file scrapes its site's real 賃貸 vertical.
  if (dealType === "rent") {
    return { listings: [], source: "hatomark", areaCode, scrapedAt: Date.now(), count: 0 };
  }

  const wardName = TOKYO_WARD_MAP[areaCode] || areaCode;
  logger.info(`[Hatomark Scraper] Starting scrape`, { ward: wardName, areaCode });

  const browser = await puppeteer.launch({
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  });
  const allListings: PropertyListing[] = [];
  const scrapeErrors: string[] = [];

  try {
    const page = await browser.newPage();
    await page.setUserAgent(config.userAgent);
    await page.setViewport({ width: 1280, height: 800 });

    // "office" is hatomark's for-sale building category (事務所・店舗・ビル) —
    // confirmed against the site's own nav, which uses "office" under buy/ and
    // reserves "biz/office" for the separate rent/ section. Its search results
    // title reads "〜の売事務所の検索結果".
    const catMap: Record<string, string> = {
      land: "土地",
      house: "一戸建て",
      mansion: "マンション",
      office: "ビル",
      // その他: 一棟売アパート / 一棟売マンション. Fetched for the ビル label because cli.ts widens アパート and 一棟マンション to it.
      other: "ビル",
    };
    const categories = filterTypes && filterTypes.length > 0
      ? Object.entries(catMap).filter(([, label]) => filterTypes.includes(label)).map(([key]) => key)
      : Object.keys(catMap);

    if (categories.length === 0) {
      logger.info(`[Hatomark Scraper] No matching categories for ${wardName}, skipping`);
      return { listings: [], source: "hatomark", areaCode, scrapedAt: Date.now(), count: 0 };
    }

    const MAX_PAGES = 20;
    const seenUrls = new Set<string>();

    for (const cat of categories) {
      logger.info(`[Hatomark Scraper] Category ${cat} for ${wardName}...`);
      let totalExpected = 0;

      for (let p = 1; p <= MAX_PAGES; p++) {
        const url = `https://www.hatomarksite.com/search/zentaku/buy/${cat}/area/13/list?m_adr[]=${areaCode}&page=${p}`;
        logger.info(`[Hatomark Scraper] Loading page ${p} (${cat}) for ${wardName}...`);

        try {
          const resp = await page.goto(url, { waitUntil: "networkidle2", timeout: 60000 });
          // Site 403s outdated Chrome UAs (<=131); report it instead of "no listings".
          if (resp && resp.status() >= 400) {
            scrapeErrors.push(`HTTP ${resp.status()} on ${cat}/page${p}`);
            break;
          }
        } catch {
          // Some categories (e.g. office/ビル) keep a network connection open
          // past networkidle2's quiet window — the navigation call reports a
          // timeout, but the DOM has already rendered by then. Don't bail
          // here; fall through to the selector wait below, which is the real
          // signal for "did content actually show up".
          logger.warn(`[Hatomark Scraper] goto reported timeout on page ${p}, checking DOM anyway`);
        }

        try {
          await page.waitForSelector(".search-result-box.detail-link", { timeout: 15000 });
        } catch {
          // Page 1 with no result boxes and no 0件 notice is a challenge page or a redesign, not empty stock.
          const seen = await page.evaluate(() => ({ title: document.title, text: (document.body?.innerText || "").replace(/\s+/g, " ").slice(0, 160) })).catch(() => ({ title: "", text: "" }));
          if (p === 1 && !/0件|該当する物件(が|は)(ありません|見つかりません)/.test(seen.text)) {
            scrapeErrors.push(`no result boxes on ${cat}/page1 (title="${seen.title}", text="${seen.text}")`);
          }
          logger.warn(`[Hatomark Scraper] No listings on page ${p}, stopping (title="${seen.title}")`);
          break;
        }

        await new Promise((r) => setTimeout(r, 2000));

        // Get total expected count from page 1
        if (p === 1) {
          totalExpected = await page.evaluate(() => {
            const m = document.body?.textContent?.match(/(\d+)\s*件/);
            return m ? parseInt(m[1]) : 0;
          });
          logger.info(`[Hatomark Scraper] Total expected: ${totalExpected}`);
        }

        const listings = await extractListings(page, catMap[cat]);

        // Dedup against previously seen URLs
        const newListings = listings.filter((l) => {
          if (!l.url) return true;
          if (seenUrls.has(l.url)) return false;
          seenUrls.add(l.url);
          return true;
        });

        if (newListings.length === 0) {
          logger.info(`[Hatomark Scraper] Page ${p}: no new listings, stopping`);
          break;
        }

        logger.info(`[Hatomark Scraper] Page ${p}: ${newListings.length} new listings (total: ${allListings.length + newListings.length})`);
        allListings.push(...newListings);

        // Stop if we've collected all expected listings
        if (totalExpected > 0 && allListings.length >= totalExpected) {
          logger.info(`[Hatomark Scraper] Reached expected total (${totalExpected}), stopping`);
          break;
        }
      }
    }

    logger.info(
      `[Hatomark Scraper] Scrape complete: ${allListings.length} properties`,
      { ward: wardName, pages: Math.min(allListings.length, 20) }
    );
    allListings.slice(0, 5).forEach((l, i) => {
      logger.info(
        `[Hatomark Scraper]   [${i}] ${l.ward} ${l.address} | price=${l.price}万 | land=${l.landSize}㎡ | walk=${l.walkMinutes ?? "?"}min | station=${l.station ?? "?"} | bcr=${l.buildingCoverageRatio ?? "?"}% | far=${l.floorAreaRatio ?? "?"}%`
      );
    });

    return {
      errors: scrapeErrors,
      listings: allListings,
      source: "hatomark",
      areaCode,
      scrapedAt: Date.now(),
      count: allListings.length,
    };
  } finally {
    await browser.close();
    logger.info(`[Hatomark Scraper] Browser closed`);
  }
}
