import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import {
  Building2,
  CheckCircle2,
  FileText,
  Heart,
  Loader2,
  MapPin,
  MessageSquare,
  Send,
  Train,
  AlertCircle,
} from "lucide-react";
import { formatMan } from "../lib/utils";

const BASE_URL = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, "") || "";

interface PublicListing {
  propertyType: string;
  maskedArea: string;
  ward?: string | null;
  station?: string | null;
  walkMinutes?: number | null;
  price?: number | null;
  rent?: number | null;
  dealType?: string;
  yield?: number | null;
  area?: number | null;
  landSize?: number | null;
  layout?: string | null;
  buildYear?: number | null;
  structure?: string | null;
  floorAreaRatio?: number | null;
  buildingCoverageRatio?: number | null;
  roadWidth?: number | null;
  frontage?: number | null;
  zoning?: string | null;
  floor?: number | null;
  totalFloors?: number | null;
  totalUnits?: number | null;
  elevator?: boolean | null;
}

interface InquiryAttachment {
  id?: string;
  filename: string;
  mimeType: string;
  size: number;
  dataUrl: string;
}

interface InquiryMessage {
  id: string;
  sender: "customer" | "agent";
  body: string;
  createdAt: number;
  attachments?: InquiryAttachment[];
}

function openAttachmentDataUrl(att: InquiryAttachment) {
  try {
    const [header, b64] = att.dataUrl.split(",");
    const mime = header.match(/data:([^;]+)/)?.[1] || att.mimeType;
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
    window.open(url, "_blank", "noopener,noreferrer");
  } catch {
    window.open(att.dataUrl, "_blank", "noopener,noreferrer");
  }
}

interface PublicInquiry {
  _id: string;
  interested: boolean;
  status: string;
  lastMessageAt: number;
  messages: InquiryMessage[];
}

interface PublicPropertyResponse {
  token: string;
  customerName: string;
  listing: PublicListing;
  inquiry: PublicInquiry | null;
}

function formatDateTime(ms: number) {
  return new Date(ms).toLocaleString("ja-JP", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function PublicPropertyPage() {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<PublicPropertyResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submittedNotice, setSubmittedNotice] = useState(false);

  useEffect(() => {
    if (!token) {
      setError("無効なリンクです");
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetch(`${BASE_URL}/api/public/property/${encodeURIComponent(token)}`)
      .then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json?.error || "物件情報を読み込めませんでした");
        return json as PublicPropertyResponse;
      })
      .then((json) => {
        if (!cancelled) setData(json);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "読み込みエラー");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || submitting) return;
    setSubmitting(true);
    setSubmittedNotice(false);
    try {
      const res = await fetch(
        `${BASE_URL}/api/public/property/${encodeURIComponent(token)}/interest`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message: message.trim(), interested: true }),
        },
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || "送信に失敗しました");
      setData((prev) => (prev ? { ...prev, inquiry: json as PublicInquiry } : prev));
      setMessage("");
      setSubmittedNotice(true);
    } catch (err) {
      alert(err instanceof Error ? err.message : "送信に失敗しました");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#f6f5f1] flex items-center justify-center p-6">
        <div className="flex items-center gap-2.5 text-sm font-semibold text-slate-600">
          <Loader2 className="h-5 w-5 animate-spin text-emerald-700" />
          物件情報を読み込んでいます...
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-[#f6f5f1] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl bg-white border border-slate-200 p-8 text-center shadow-sm">
          <AlertCircle className="h-10 w-10 text-rose-500 mx-auto mb-3" />
          <h1 className="text-lg font-bold text-slate-900">物件を表示できません</h1>
          <p className="mt-2 text-sm text-slate-500">{error || "リンクの有効期限が切れているか、掲載が終了しています。"}</p>
        </div>
      </div>
    );
  }

  const { listing, customerName, inquiry } = data;
  const priceText =
    listing.dealType === "rent" && listing.rent
      ? `賃料 ${listing.rent.toLocaleString()}万円/月`
      : listing.price && listing.price > 0
        ? `${formatMan(listing.price)}円`
        : "価格要相談";

  const specs: Array<{ label: string; value: string }> = [
    { label: "物件種別", value: listing.propertyType || "—" },
    { label: "エリア", value: listing.maskedArea || "—" },
    ...(listing.station
      ? [{
          label: "最寄駅",
          value:
            listing.walkMinutes != null && !listing.station.includes("徒歩")
              ? `${listing.station} 徒歩${listing.walkMinutes}分`
              : listing.station,
        }]
      : []),
    ...(listing.area ? [{ label: "専有・延床面積", value: `${listing.area}㎡` }] : []),
    ...(listing.landSize ? [{ label: "土地面積", value: `${listing.landSize}㎡` }] : []),
    ...(listing.layout ? [{ label: "間取り", value: listing.layout }] : []),
    ...(listing.buildYear ? [{ label: "築年", value: `${listing.buildYear}年築` }] : []),
    ...(listing.structure ? [{ label: "構造", value: listing.structure }] : []),
    ...(listing.floor ? [{ label: "所在階", value: `${listing.floor}階` }] : []),
    ...(listing.totalUnits ? [{ label: "総戸数", value: `${listing.totalUnits}戸` }] : []),
    ...(listing.buildingCoverageRatio || listing.floorAreaRatio
      ? [{
          label: "建ぺい率 / 容積率",
          value: `${listing.buildingCoverageRatio ?? "—"}% / ${listing.floorAreaRatio ?? "—"}%`,
        }]
      : []),
    ...(listing.roadWidth ? [{ label: "前面道路幅員", value: `${listing.roadWidth}m` }] : []),
    ...(listing.frontage ? [{ label: "間口", value: `${listing.frontage}m` }] : []),
    ...(listing.zoning ? [{ label: "用途地域", value: listing.zoning }] : []),
    ...(listing.elevator != null ? [{ label: "エレベーター", value: listing.elevator ? "あり" : "なし" }] : []),
  ];

  const messages = inquiry?.messages ?? [];

  return (
    <div className="min-h-screen bg-[#f6f5f1] text-slate-900">
      {/* Top bar */}
      <header className="border-b border-slate-200/80 bg-white/90 backdrop-blur sticky top-0 z-10">
        <div className="mx-auto max-w-3xl px-5 py-3.5 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#2f6f43] text-white font-bold text-sm">
              Z
            </div>
            <div>
              <div className="text-sm font-bold tracking-tight text-slate-900">Zephinder</div>
              <div className="text-[11px] text-slate-500">ご紹介物件の詳細</div>
            </div>
          </div>
          {customerName && (
            <span className="text-xs font-semibold text-slate-600 bg-slate-100 px-3 py-1 rounded-full">
              {customerName}様 専用ページ
            </span>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 sm:px-5 py-7 space-y-5">
        {/* Property Summary Card */}
        <section className="rounded-2xl bg-white border border-slate-200/80 shadow-xs overflow-hidden">
          <div className="p-6 border-b border-slate-100">
            <div className="flex flex-wrap items-center gap-2 mb-2.5">
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200/70 px-2.5 py-0.5 text-xs font-bold text-emerald-800">
                <Building2 className="h-3.5 w-3.5" />
                {listing.propertyType}
              </span>
              {listing.yield != null && listing.yield > 0 && (
                <span className="rounded-full bg-amber-50 border border-amber-200/70 px-2.5 py-0.5 text-xs font-bold text-amber-800">
                  想定利回り {listing.yield}%
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900 flex items-center gap-1.5">
                <MapPin className="h-5 w-5 text-emerald-700 shrink-0" />
                {listing.maskedArea}
              </h1>
              <div className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
                {priceText}
              </div>
            </div>

            {listing.station && (
              <p className="mt-2 flex items-center gap-1.5 text-sm text-slate-600">
                <Train className="h-4 w-4 text-slate-400 shrink-0" />
                {listing.walkMinutes != null && !listing.station.includes("徒歩")
                  ? `${listing.station} 徒歩${listing.walkMinutes}分`
                  : listing.station}
              </p>
            )}
          </div>

          {/* Safe Specs Grid */}
          <div className="p-6">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
              物件概要
            </h2>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2.5">
              {specs.map((item) => (
                <div
                  key={item.label}
                  className="flex items-baseline justify-between gap-4 border-b border-slate-100 pb-2 text-sm"
                >
                  <dt className="text-slate-500 shrink-0">{item.label}</dt>
                  <dd className="font-semibold text-slate-900 text-right">{item.value}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-4 text-xs text-slate-400 leading-relaxed">
              ※ 物件名・詳細所在地・販売図面などの詳細情報は、下記よりお問い合わせいただいた後に担当者から直接ご案内いたします。
            </p>
          </div>
        </section>

        {/* Interest & Messaging Card */}
        <section className="rounded-2xl bg-white border border-slate-200/80 shadow-xs p-6 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <MessageSquare className="h-4 w-4 text-emerald-700" />
                {inquiry ? "担当者とのメッセージ" : "この物件に興味がありますか？"}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {inquiry
                  ? "追加のご質問や内見希望日時などがあれば、こちらからメッセージを送れます。"
                  : "ボタンを押すだけで担当者に通知されます。ご質問があればあわせてご記入ください。"}
              </p>
            </div>
            {inquiry?.interested && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-bold text-emerald-800 shrink-0">
                <CheckCircle2 className="h-3.5 w-3.5" />
                問い合わせ済み
              </span>
            )}
          </div>

          {/* Conversation History */}
          {messages.length > 0 && (
            <div className="space-y-3 rounded-xl bg-slate-50 border border-slate-100 p-4 max-h-96 overflow-y-auto">
              {messages.map((m) => {
                const isCustomer = m.sender === "customer";
                return (
                  <div
                    key={m.id}
                    className={`flex flex-col ${isCustomer ? "items-end" : "items-start"}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
                        isCustomer
                          ? "bg-[#2f6f43] text-white rounded-br-sm"
                          : "bg-white border border-slate-200 text-slate-800 rounded-bl-sm"
                      }`}
                    >
                      <div>{m.body}</div>
                      {m.attachments && m.attachments.length > 0 && (
                        <div className="mt-2.5 space-y-2">
                          {m.attachments.map((att, idx) =>
                            att.mimeType.startsWith("image/") ? (
                              <button
                                key={att.id || idx}
                                type="button"
                                onClick={() => openAttachmentDataUrl(att)}
                                className="block overflow-hidden rounded-lg border border-slate-200 cursor-pointer"
                                title={att.filename}
                              >
                                <img
                                  src={att.dataUrl}
                                  alt={att.filename}
                                  className="max-h-56 max-w-full object-contain bg-slate-50"
                                />
                              </button>
                            ) : (
                              <button
                                key={att.id || idx}
                                type="button"
                                onClick={() => openAttachmentDataUrl(att)}
                                className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 cursor-pointer"
                              >
                                <FileText className="h-4 w-4 shrink-0 text-emerald-700" />
                                <span className="truncate max-w-[240px]">{att.filename}</span>
                                <span className="text-slate-400 shrink-0">
                                  ({Math.max(1, Math.round(att.size / 1024))}KB)
                                </span>
                              </button>
                            ),
                          )}
                        </div>
                      )}
                    </div>
                    <span className="mt-1 px-1 text-[11px] text-slate-400">
                      {isCustomer ? "あなた" : "担当者"} · {formatDateTime(m.createdAt)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          {submittedNotice && (
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs font-semibold text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
              担当者へ送信しました。折り返しご連絡いたします。
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3">
            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              rows={3}
              placeholder={
                inquiry
                  ? "追加のメッセージを入力..."
                  : "任意：ご質問・ご希望（例：販売図面を見たい、内見を希望したい など）"
              }
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/15"
            />
            <button
              type="submit"
              disabled={submitting || (Boolean(inquiry) && !message.trim())}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-[#2f6f43] hover:bg-[#265a36] disabled:opacity-50 px-6 py-3 text-sm font-bold text-white shadow-xs transition-colors cursor-pointer"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : inquiry ? (
                <Send className="h-4 w-4" />
              ) : (
                <Heart className="h-4 w-4" />
              )}
              {inquiry ? "メッセージを送信" : "この物件に興味あり・問い合わせる"}
            </button>
          </form>
        </section>
      </main>
    </div>
  );
}
