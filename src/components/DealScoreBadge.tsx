import { useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, ChevronDown, ChevronUp, Sparkles } from "lucide-react";
import type { ReactNode } from "react";
import type { DealSignal, Doc } from "../lib/dataModel";
import { formatMan } from "../lib/utils";

const DAY_MS = 24 * 60 * 60 * 1000;

export function getListingDealScore(
  listing: Doc<"listings"> | undefined,
  match?: Doc<"matching">,
): number | undefined {
  const s = listing?.dealScore ?? match?.dealScore;
  return typeof s === "number" && Number.isFinite(s) ? s : undefined;
}

export function getListingDealSignals(
  listing: Doc<"listings"> | undefined,
  match?: Doc<"matching">,
): DealSignal[] {
  const arr = listing?.dealSignals ?? match?.dealSignals;
  return Array.isArray(arr) ? arr : [];
}

export function getListingDealFlags(
  listing: Doc<"listings"> | undefined,
  match?: Doc<"matching">,
): string[] {
  const arr = listing?.dealFlags ?? match?.dealFlags;
  return Array.isArray(arr) ? arr : [];
}

/** 売り急ぎ: the deal score's signal (d) is 0.5 or more. Same rule for the card tag and the list filter. */
export function isUrgentSale(listing: Doc<"listings"> | undefined, match?: Doc<"matching">): boolean {
  const sigD = getListingDealSignals(listing, match).find((s) => s.key === "d");
  return !!sigD && sigD.value >= 0.5;
}

/** Lines explaining a 売り急ぎ score from the listing's own fields; the signal's reason string alone hides the numbers. */
function urgencyDetails(listing: Doc<"listings"> | undefined, signal: DealSignal, now = Date.now()): string[] {
  const lines: string[] = [];
  if (listing?.postedAt) {
    const days = Math.max(0, Math.floor((now - listing.postedAt) / DAY_MS));
    const label = listing.postedDateKind === "updated" ? "情報更新日（更新・再掲載）" : "掲載日";
    lines.push(`${label}: ${new Date(listing.postedAt).toLocaleDateString("ja-JP")}（${days}日前）`);
  }
  if (listing?.priceChangedAt) {
    // When our scraper first saw the new price, not the portal's own change date.
    const word = listing.previousPrice && listing.price && listing.price > listing.previousPrice ? "値上げ" : "値下げ";
    lines.push(`${word}確認日: ${new Date(listing.priceChangedAt).toLocaleDateString("ja-JP")}`);
  }
  const chain = [listing?.initialPrice, listing?.previousPrice, listing?.price]
    .filter((p): p is number => typeof p === "number" && p > 0)
    .filter((p, i, arr) => i === 0 || p !== arr[i - 1]);
  if (chain.length >= 2) {
    const pct = ((chain[chain.length - 1] - chain[0]) / chain[0]) * 100;
    lines.push(`価格推移: ${chain.map((p) => `${formatMan(p)}円`).join(" → ")}（${pct > 0 ? "+" : ""}${pct.toFixed(1)}%）`);
  } else {
    lines.push("価格推移: 取得後の価格変更なし");
  }
  if (signal.reason) lines.push(`判定根拠: ${signal.reason}`);
  return lines;
}

/** Hover / focus (tap on touch) popover, portaled to <body> so the card's overflow-hidden can't clip it. */
function HoverNote({ children, lines }: { children: ReactNode; lines: string[] }) {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const show = (e: { currentTarget: HTMLElement }) => {
    const r = e.currentTarget.getBoundingClientRect();
    setPos({ top: r.bottom + 4, left: Math.max(8, Math.min(r.left, window.innerWidth - 328)) });
  };
  const hide = () => setPos(null);
  return (
    <span className="inline-flex" tabIndex={0} onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide}>
      {children}
      {pos &&
        createPortal(
          <span
            role="tooltip"
            style={{ top: pos.top, left: pos.left }}
            className="fixed z-50 w-80 rounded-lg border border-slate-200 bg-white p-2.5 text-left text-[12.5px] font-normal leading-relaxed text-slate-700 shadow-lg pointer-events-none"
          >
            {lines.map((l) => (
              <span key={l} className="block">{l}</span>
            ))}
            <span className="mt-1 block text-[11.5px] text-slate-500">
              ※価格推移は当システムが初めて取得した後の変更のみです。それ以前の価格は掲載元が公開していないため分かりません。
            </span>
          </span>,
          document.body,
        )}
    </span>
  );
}

export function DealScoreBadge({
  listing,
  match,
  compact = false,
}: {
  listing: Doc<"listings"> | undefined;
  match?: Doc<"matching">;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const score = getListingDealScore(listing, match);
  const signals = getListingDealSignals(listing, match);
  const flags = getListingDealFlags(listing, match);
  const urgency = signals.find((s) => s.key === "d");

  if (score == null && flags.length === 0) return null;

  const rounded = score != null ? Math.round(score) : null;
  const tone =
    rounded == null
      ? ""
      : rounded >= 75
        ? "bg-emerald-600 text-white"
        : rounded >= 60
          ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
          : rounded >= 45
            ? "bg-amber-50 text-amber-800 border border-amber-200"
            : "bg-slate-100 text-slate-600 border border-slate-200";

  return (
    <div
      className="flex flex-col gap-1.5 w-full"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        {rounded != null && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (signals.length > 0) setOpen((v) => !v);
            }}
            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[12.5px] font-bold transition-all ${tone} ${
              signals.length > 0 ? "cursor-pointer hover:opacity-90" : "cursor-default"
            }`}
            title="割安度・お買い得スコア（クリックで内訳を表示）"
          >
            <Sparkles className="w-3 h-3 shrink-0" />
            <span>お買い得 {rounded}点</span>
            {signals.length > 0 &&
              (open ? (
                <ChevronUp className="w-3 h-3 shrink-0" />
              ) : (
                <ChevronDown className="w-3 h-3 shrink-0" />
              ))}
          </button>
        )}

        {urgency && isUrgentSale(listing, match) && (
          <HoverNote lines={urgencyDetails(listing, urgency)}>
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[12px] font-bold bg-amber-50 text-amber-800 border border-amber-200 cursor-help">
              売り急ぎ
            </span>
          </HoverNote>
        )}

        {flags.map((flag, i) => (
          <span
            key={`${flag}-${i}`}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[12px] font-bold bg-rose-50 text-rose-700 border border-rose-200"
            title={flag}
          >
            <AlertTriangle className="w-3 h-3 shrink-0 text-rose-600" />
            <span>{flag}</span>
          </span>
        ))}
      </div>

      {open && signals.length > 0 && !compact && (
        <div className="mt-0.5 rounded-lg border border-slate-200 bg-slate-50/80 px-3 py-2 text-[12.5px] text-slate-700 space-y-1">
          {signals.map((s) => (
            <div key={s.key} className="flex items-start justify-between gap-3">
              {s.key === "d" ? (
                <HoverNote lines={urgencyDetails(listing, s)}>
                  <span className="font-semibold text-slate-800 shrink-0 underline decoration-dotted cursor-help">
                    {s.label}
                  </span>
                </HoverNote>
              ) : (
                <span className="font-semibold text-slate-800 shrink-0">
                  {s.label}
                </span>
              )}
              <span className="text-slate-600 flex-1">{s.reason}</span>
              <span className="font-mono text-[11.5px] font-bold text-slate-500 shrink-0">
                {Math.round(s.value * 100)}点 (重み{s.weight})
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
