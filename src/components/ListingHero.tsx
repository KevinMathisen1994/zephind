import { useState, type ReactNode } from "react";
import { TrainFront } from "lucide-react";
import type { Doc } from "../lib/dataModel";
import { formatMan } from "../lib/utils";

const TSUBO = 3.305785;

function spec(listing: Doc<"listings">, ...labels: string[]): string | undefined {
  const specs = (listing.specs ?? {}) as Record<string, string>;
  return labels.map((l) => specs[l]).find(Boolean);
}

type Stat = { label: string; value: string; sub?: string };

/** Every known spec, most important first; the first four sit beside the photo, the rest wrap below. */
function listingStats(l: Doc<"listings">): Stat[] {
  const year = new Date().getFullYear();
  const tsubo = (m2: number | null | undefined) =>
    m2 != null ? `${(m2 / TSUBO).toFixed(2)}坪` : undefined;
  const area = spec(l, "建物面積", "専有面積", "延床面積");
  const structure =
    spec(l, "構造・工法") || l.structure || l.structureType || spec(l, "建物構造", "構造");
  const stats: (Stat | false | "" | null | undefined)[] = [
    (spec(l, "土地面積") || l.landSize != null) && {
      label: "土地面積",
      value: spec(l, "土地面積") ?? `${l.landSize}㎡`,
      sub: tsubo(l.landSize),
    },
    (area || l.area != null) && {
      label: "専有/延床面積",
      value: area ?? `${l.area}㎡`,
      sub: tsubo(l.area),
    },
    l.roadWidth != null && { label: "前面道路", value: `幅員${l.roadWidth}m` },
    (l.buildingCoverageRatio != null || l.floorAreaRatio != null) && {
      label: "建ぺい率/容積率",
      value: `${l.buildingCoverageRatio ?? "—"}% / ${l.floorAreaRatio ?? "—"}%`,
    },
    l.yield != null && { label: "利回り", value: `${l.yield}%` },
    (l.layout || spec(l, "間取り")) && { label: "間取り", value: (l.layout || spec(l, "間取り"))! },
    l.buildYear != null && {
      label: "築年",
      value: `${l.buildYear}年`,
      sub: l.buildYear >= year ? "新築" : `築${year - l.buildYear}年`,
    },
    structure && { label: "構造", value: structure },
    l.floor != null && {
      label: "階数",
      value: l.floor < 0 ? `地下${-l.floor}階` : `${l.floor}階`,
    },
    l.totalUnits != null && { label: "総戸数", value: `${l.totalUnits}戸` },
    l.elevators != null && { label: "EV", value: l.elevators === 0 ? "なし" : `${l.elevators}基` },
    l.frontage != null && { label: "間口", value: `${l.frontage}m` },
  ];
  return stats.filter((s): s is Stat => !!s);
}

function StatGrid({ stats }: { stats: Stat[] }) {
  return (
    <div className="grid grid-cols-2 gap-y-4 sm:grid-cols-4">
      {stats.map((s) => (
        <div key={s.label} className="min-w-0 border-[var(--border-subtle)] px-3 first:pl-0 sm:border-l sm:[&:nth-child(4n+1)]:border-l-0 sm:[&:nth-child(4n+1)]:pl-0">
          <div className="text-xs text-slate-500">{s.label}</div>
          <div className="mt-1 line-clamp-2 text-[15px] font-bold text-slate-900">{s.value}</div>
          {s.sub && <div className="text-xs text-slate-500">{s.sub}</div>}
        </div>
      ))}
    </div>
  );
}

export default function ListingHero({ listing, badges }: { listing: Doc<"listings">; badges?: ReactNode }) {
  // Photos near the frame shape fill it (slight crop) instead of leaving thin blurred bars.
  const [fill, setFill] = useState(false);
  const stats = listingStats(listing);
  const top = stats.slice(0, 4);
  const rest = stats.slice(4);
  const images = listing.images ?? [];
  const sizeM2 = listing.landSize ?? listing.area;
  const perTsubo = listing.price && sizeM2 ? Math.round(listing.price / (sizeM2 / TSUBO)) : undefined;
  const walk = listing.walkMinutes != null ? `徒歩${listing.walkMinutes}分` : undefined;

  return (
    <div className="rounded-2xl border border-[var(--border-subtle)] bg-white p-5 shadow-sm">
      <div className="md:flex md:items-start md:gap-8">
        {images[0] && (
          <div className="relative mb-5 aspect-[4/3] w-full shrink-0 overflow-hidden rounded-xl bg-slate-100 md:mb-0 md:w-[45%]">
            {/* Blurred copy fills the frame so photos of any shape show whole */}
            <img
              src={images[0]}
              alt=""
              aria-hidden
              referrerPolicy="no-referrer"
              className="absolute inset-0 h-full w-full scale-110 object-cover opacity-60 blur-xl"
            />
            <img
              src={images[0]}
              alt="物件写真"
              referrerPolicy="no-referrer"
              className={`relative h-full w-full ${fill ? "object-cover" : "object-contain"}`}
              onLoad={(e) => {
                const r = e.currentTarget.naturalWidth / e.currentTarget.naturalHeight;
                setFill(Math.abs(r / (4 / 3) - 1) < 0.2);
              }}
              onError={(e) => (e.currentTarget.parentElement!.style.display = "none")}
            />
            <div className="absolute left-3 top-3 flex gap-1.5">
              {listing.propertyType && (
                <span className="rounded-full bg-slate-900/90 px-2.5 py-1 text-xs font-bold text-white">
                  {listing.propertyType}
                </span>
              )}
              {walk && (
                <span className="rounded-full bg-white/90 px-2.5 py-1 text-xs font-bold text-slate-900">
                  駅{walk}
                </span>
              )}
            </div>
            {images.length > 1 && (
              <span className="absolute bottom-3 right-3 rounded-full bg-black/60 px-2 py-0.5 text-xs font-bold text-white">
                全{images.length}枚
              </span>
            )}
          </div>
        )}

        <div className="min-w-0 flex-1">
          {listing.ward && <div className="text-xs text-slate-500">{listing.ward}</div>}
          <h2 className="mt-1 text-[24px] font-bold leading-tight text-[var(--text-primary)]">
            {listing.address || "物件詳細"}
          </h2>
          {(listing.station || walk) && (
            <div className="mt-2 flex items-center gap-1.5 text-[14px] text-slate-700">
              <TrainFront className="h-4 w-4 shrink-0 text-slate-500" />
              {[listing.station, walk].filter(Boolean).join(" ")}
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-end justify-between gap-3 rounded-xl bg-slate-50 px-5 py-4">
            <div>
              <div className="text-xs text-slate-500">{listing.dealType === "rent" ? "賃料" : "価格"}</div>
              {listing.price ? (
                <div className="mt-1">
                  <span className="text-[34px] font-extrabold leading-none text-slate-900 font-data">
                    {formatMan(listing.price)}
                  </span>
                  <span className="ml-1 text-[14px] font-bold text-slate-900">円</span>
                </div>
              ) : (
                <div className="mt-1 text-[18px] font-bold text-slate-700">価格未定</div>
              )}
            </div>
            {perTsubo != null && listing.dealType !== "rent" && (
              <div className="text-right">
                <div className="text-xs text-slate-500">坪単価</div>
                <div className="mt-0.5 text-[15px] font-bold text-slate-900">約{perTsubo.toLocaleString()}万円/坪</div>
              </div>
            )}
          </div>

          {badges && <div className="mt-3">{badges}</div>}
          {top.length > 0 && (
            <div className="mt-4">
              <StatGrid stats={top} />
            </div>
          )}
        </div>
      </div>

      {rest.length > 0 && (
        <div className="mt-5 border-t border-[var(--border-subtle)] pt-5">
          <StatGrid stats={rest} />
        </div>
      )}
    </div>
  );
}
