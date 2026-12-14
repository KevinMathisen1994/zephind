import { useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle } from "lucide-react";
import type { ReactNode } from "react";
import type { DealSignal, Doc } from "../lib/dataModel";
import { formatMan } from "../lib/utils";

const DAY_MS = 24 * 60 * 60 * 1000;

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
// Fixed px, not w-80: the app's root font size makes 20rem wider than the clamp below assumes.
const TIP_W = 320;

function HoverNote({ children, lines }: { children: ReactNode; lines: string[] }) {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const show = (e: { currentTarget: HTMLElement }) => {
    const r = e.currentTarget.getBoundingClientRect();
    setPos({ top: r.bottom + 4, left: Math.max(8, Math.min(r.left, window.innerWidth - TIP_W - 8)) });
  };
  const hide = () => setPos(null);
  return (
    <span className="inline-flex" tabIndex={0} onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide}>
      {children}
      {pos &&
        createPortal(
          <span
            role="tooltip"
            style={{ top: pos.top, left: pos.left, width: TIP_W }}
            className="fixed z-50 rounded-lg border border-slate-200 bg-white p-2.5 text-left text-[12.5px] font-normal leading-relaxed text-slate-700 shadow-lg pointer-events-none"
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

/** 売り急ぎ tag and warning flags. The お買い得 score itself is no longer shown (the AI 評価 covers it). */
export function DealScoreBadge({
  listing,
  match,
}: {
  listing: Doc<"listings"> | undefined;
  match?: Doc<"matching">;
}) {
  const urgency = getListingDealSignals(listing, match).find((s) => s.key === "d");
  const flags = getListingDealFlags(listing, match);
  const urgent = !!urgency && isUrgentSale(listing, match);
  if (!urgent && flags.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-1.5 w-full" onClick={(e) => e.stopPropagation()}>
      {urgent && (
        <HoverNote lines={urgencyDetails(listing, urgency!)}>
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
  );
}
