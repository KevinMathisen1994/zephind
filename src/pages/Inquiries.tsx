import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Building2,
  CheckCircle2,
  ExternalLink,
  Heart,
  Loader2,
  Mail,
  MapPin,
  MessageSquare,
  Send,
  Train,
} from "lucide-react";
import { useApiMutation as useMutation, useApiQuery as useQuery } from "../hooks/useApi";
import { api } from "../lib/api";
import { formatMan } from "../lib/utils";
import { Button } from "../components/ui/button";

interface InquiryMessage {
  id: string;
  sender: "customer" | "agent";
  body: string;
  createdAt: number;
}

interface InquiryRow {
  _id: string;
  customerId: string;
  customerName?: string;
  customerEmail?: string;
  orderId?: string;
  orderName?: string;
  listingId: string;
  shareToken: string;
  interested: boolean;
  status: "new" | "replied" | "closed";
  unreadByAgent: boolean;
  lastMessageAt: number;
  messages: InquiryMessage[];
  listing?: {
    _id: string;
    title?: string;
    address?: string;
    ward?: string;
    price?: number;
    rent?: number;
    area?: number;
    landSize?: number;
    layout?: string;
    station?: string;
    walkMinutes?: number;
    propertyType?: string;
    buildYear?: number;
    structure?: string;
    yield?: number;
    source?: string;
    url?: string;
    dealType?: string;
  } | null;
}

function formatTime(ms: number) {
  return new Date(ms).toLocaleString("ja-JP", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function InquiriesPage() {
  const navigate = useNavigate();
  const inquiries = useQuery(api.inquiries.list) as InquiryRow[] | undefined;
  const markRead = useMutation(api.inquiries.markRead);
  const sendReply = useMutation(api.inquiries.reply);
  const updateStatus = useMutation(api.inquiries.updateStatus);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<"all" | "unread" | "new" | "replied" | "closed">("all");
  const [replyText, setReplyText] = useState("");
  const [sending, setSending] = useState(false);
  const [sendFeedback, setSendFeedback] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const list = inquiries ?? [];
    if (statusFilter === "unread") return list.filter((i) => i.unreadByAgent);
    if (statusFilter === "all") return list;
    return list.filter((i) => i.status === statusFilter);
  }, [inquiries, statusFilter]);

  const selected = useMemo(() => {
    if (!filtered.length) return null;
    return filtered.find((i) => i._id === selectedId) ?? filtered[0];
  }, [filtered, selectedId]);

  // Mark as read when opened
  useEffect(() => {
    if (selected?.unreadByAgent) {
      void markRead({ id: selected._id }).catch(() => {});
    }
  }, [selected?._id, selected?.unreadByAgent]);

  const handleReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !replyText.trim() || sending) return;
    setSending(true);
    setSendFeedback(null);
    try {
      const res = (await sendReply({
        id: selected._id,
        message: replyText.trim(),
      })) as { emailSent?: boolean; emailError?: string };
      setReplyText("");
      setSendFeedback(
        res?.emailSent
          ? "返信を保存し、顧客へメール送信しました"
          : `返信を保存しました${res?.emailError ? `（メール未送信: ${res.emailError}）` : ""}`,
      );
      setTimeout(() => setSendFeedback(null), 4000);
    } catch (err) {
      alert(err instanceof Error ? err.message : "返信に失敗しました");
    } finally {
      setSending(false);
    }
  };

  const unreadCount = (inquiries ?? []).filter((i) => i.unreadByAgent).length;

  return (
    <div className="page-shell space-y-5">
      <div className="page-header">
        <div>
          <h1 className="page-title flex items-center gap-2.5">
            顧客からの反響
            {unreadCount > 0 && (
              <span className="rounded-full bg-emerald-700 px-2.5 py-0.5 text-xs font-bold text-white">
                未読 {unreadCount}件
              </span>
            )}
          </h1>
          <p className="page-subtitle">
            新着物件メールから興味を示した顧客のメッセージ確認・返信ができます
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { key: "all", label: "すべて" },
              { key: "unread", label: `未読 (${unreadCount})` },
              { key: "new", label: "未返信" },
              { key: "replied", label: "返信済み" },
              { key: "closed", label: "完了" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setStatusFilter(tab.key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                statusFilter === tab.key
                  ? "bg-[var(--brand)] text-white"
                  : "bg-white border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-slate-50"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {inquiries === undefined ? (
        <div className="flex items-center justify-center py-16 text-sm text-[var(--text-muted)] gap-2">
          <Loader2 className="h-4 w-4 animate-spin" />
          読み込み中...
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-white p-12 text-center space-y-2">
          <MessageSquare className="h-9 w-9 text-slate-300 mx-auto" />
          <p className="text-sm font-bold text-slate-700">まだ反響メッセージがありません</p>
          <p className="text-xs text-slate-500">
            顧客へ配信された新着物件メールから「興味あり」が送信されると、ここに届きます。
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Pane: Incoming List */}
          <div className="lg:col-span-4 space-y-2">
            {filtered.map((item) => {
              const isSelected = selected?._id === item._id;
              const lastMsg = item.messages?.[item.messages.length - 1];
              const l = item.listing;
              return (
                <button
                  key={item._id}
                  type="button"
                  onClick={() => setSelectedId(item._id)}
                  className={`w-full text-left rounded-xl border p-3.5 transition-all cursor-pointer ${
                    isSelected
                      ? "border-emerald-700 bg-emerald-50/40 shadow-2xs"
                      : "border-[var(--border-subtle)] bg-white hover:border-[var(--border-strong)]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {item.unreadByAgent && (
                        <span className="h-2 w-2 rounded-full bg-emerald-600 shrink-0" />
                      )}
                      <span className="font-bold text-sm text-slate-900 truncate">
                        {item.customerName || "お客様"}
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-400 shrink-0">
                      {formatTime(item.lastMessageAt)}
                    </span>
                  </div>

                  <div className="mt-1 flex items-center gap-1.5 text-xs text-slate-600 truncate">
                    <Heart className="h-3 w-3 text-rose-500 fill-rose-500 shrink-0" />
                    <span className="truncate font-medium">
                      {l?.title || l?.address || l?.ward || "対象物件"}
                    </span>
                  </div>

                  {lastMsg && (
                    <p className="mt-1.5 text-xs text-slate-500 line-clamp-2">
                      {lastMsg.sender === "agent" ? "返信: " : ""}
                      {lastMsg.body}
                    </p>
                  )}

                  <div className="mt-2 flex items-center justify-between">
                    <span
                      className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                        item.status === "new"
                          ? "bg-amber-50 text-amber-800 border border-amber-200"
                          : item.status === "replied"
                            ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                            : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {item.status === "new" ? "未返信" : item.status === "replied" ? "返信済み" : "完了"}
                    </span>
                    {l?.price ? (
                      <span className="text-xs font-bold text-slate-700">
                        {formatMan(l.price)}円
                      </span>
                    ) : null}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right Pane: Thread & Full Property Info */}
          {selected && (
            <div className="lg:col-span-8 rounded-2xl border border-[var(--border-subtle)] bg-white overflow-hidden shadow-2xs">
              {/* Header */}
              <div className="p-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg font-bold text-slate-900">
                      {selected.customerName || "お客様"}
                    </h2>
                    <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 border border-rose-200 px-2.5 py-0.5 text-xs font-bold text-rose-700">
                      <Heart className="h-3 w-3 fill-rose-500" />
                      興味あり
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                    {selected.customerEmail && (
                      <span className="flex items-center gap-1">
                        <Mail className="h-3.5 w-3.5" />
                        {selected.customerEmail}
                      </span>
                    )}
                    {selected.orderName && <span>検索条件: {selected.orderName}</span>}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      updateStatus({
                        id: selected._id,
                        status: selected.status === "closed" ? "replied" : "closed",
                      })
                    }
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {selected.status === "closed" ? "対応中に戻す" : "完了にする"}
                  </Button>
                </div>
              </div>

              {/* Full Property Card (visible to broker) */}
              {selected.listing && (
                <div className="mx-5 mt-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {selected.listing.propertyType && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-white border border-slate-200 px-2 py-0.5 text-[11px] font-bold text-slate-700">
                            <Building2 className="h-3 w-3 text-emerald-700" />
                            {selected.listing.propertyType}
                          </span>
                        )}
                        {selected.listing.source && (
                          <span className="rounded-md bg-slate-200/70 px-2 py-0.5 text-[11px] font-bold text-slate-700 uppercase">
                            {selected.listing.source}
                          </span>
                        )}
                        {selected.listing.yield ? (
                          <span className="rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                            利回り {selected.listing.yield}%
                          </span>
                        ) : null}
                      </div>

                      <div className="text-sm font-bold text-slate-900">
                        {selected.listing.title || selected.listing.address || "対象物件"}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                        {selected.listing.address && (
                          <span className="flex items-center gap-1">
                            <MapPin className="h-3.5 w-3.5 text-slate-400" />
                            {selected.listing.address}
                          </span>
                        )}
                        {selected.listing.station && (
                          <span className="flex items-center gap-1">
                            <Train className="h-3.5 w-3.5 text-slate-400" />
                            {selected.listing.station}
                            {selected.listing.walkMinutes != null ? ` 徒歩${selected.listing.walkMinutes}分` : ""}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="text-right shrink-0 space-y-2">
                      <div className="text-lg font-black text-slate-900">
                        {selected.listing.price
                          ? `${formatMan(selected.listing.price)}円`
                          : "価格要相談"}
                      </div>
                      <div className="flex items-center justify-end gap-1.5">
                        {selected.orderId && (
                          <button
                            type="button"
                            onClick={() =>
                              navigate(
                                `/orders/${encodeURIComponent(selected.orderId!)}?focusListing=${encodeURIComponent(selected.listingId)}`,
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-lg bg-white border border-slate-200 px-2.5 py-1 text-xs font-bold text-emerald-800 hover:bg-emerald-50 cursor-pointer"
                          >
                            物件詳細を開く
                          </button>
                        )}
                        {selected.listing.url && /^https?:\/\//i.test(selected.listing.url) && (
                          <a
                            href={selected.listing.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg bg-white border border-slate-200 px-2.5 py-1 text-xs font-bold text-slate-600 hover:bg-slate-100"
                          >
                            掲載元
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Messages Thread */}
              <div className="p-5 space-y-3 max-h-[380px] overflow-y-auto">
                {(selected.messages ?? []).map((m) => {
                  const isAgent = m.sender === "agent";
                  return (
                    <div
                      key={m.id}
                      className={`flex flex-col ${isAgent ? "items-end" : "items-start"}`}
                    >
                      <div
                        className={`max-w-[82%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
                          isAgent
                            ? "bg-[var(--brand)] text-white rounded-br-sm"
                            : "bg-slate-100 text-slate-900 rounded-bl-sm"
                        }`}
                      >
                        {m.body}
                      </div>
                      <span className="mt-1 px-1 text-[11px] text-slate-400">
                        {isAgent ? "あなた（返信）" : selected.customerName || "顧客"} ·{" "}
                        {formatTime(m.createdAt)}
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Reply Box */}
              <form
                onSubmit={handleReply}
                className="p-4 border-t border-slate-100 bg-slate-50/50 space-y-2.5"
              >
                {sendFeedback && (
                  <div className="text-xs font-bold text-emerald-700 flex items-center gap-1.5">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {sendFeedback}
                  </div>
                )}
                <textarea
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  rows={3}
                  placeholder="顧客への返信メッセージを入力...（送信すると顧客のメールアドレスにも届きます）"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/15"
                />
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500">
                    送信先: {selected.customerEmail || "メールアドレス未登録"}
                  </span>
                  <Button type="submit" disabled={sending || !replyText.trim()}>
                    {sending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Send className="h-4 w-4" />
                    )}
                    返信を送信
                  </Button>
                </div>
              </form>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
