import { NavLink, useNavigate } from "react-router-dom";
import { useApiQuery as useQuery } from "../../hooks/useApi";
import { api } from "../../lib/api";
import { useClerk, useUser } from "@clerk/clerk-react";
import { isClerkEnabled } from "../../Providers";
import {
  Bell,
  Bookmark,
  BriefcaseBusiness,
  FileStack,
  Inbox,
  LogOut,
  Map,
  MessageSquare,
  Plus,
  Search,
  Sparkles,
  Users,
  Wrench,
  type LucideIcon,
} from "lucide-react";

type NavItem = {
  to: string;
  label: string;
  desc: string;
  icon: LucideIcon;
};

const navSections: { label: string; items: NavItem[] }[] = [
  {
    label: "探す",
    items: [
      { to: "/orders", label: "物件検索", desc: "条件登録と自動マッチング", icon: Search },
      { to: "/map", label: "地図分析", desc: "東京広域・水害ハザード", icon: Map },
      { to: "/saved", label: "保存物件", desc: "検討中のお気に入り", icon: Bookmark },
      { to: "/mail", label: "受信メール", desc: "業者メールと抽出物件", icon: Inbox },
    ],
  },
  {
    label: "営業",
    items: [
      { to: "/customers", label: "顧客管理", desc: "買主プロファイル", icon: Users },
      { to: "/inquiries", label: "顧客からの反響", desc: "興味あり・メッセージ返信", icon: MessageSquare },
      { to: "/deals", label: "案件・提案管理", desc: "提案履歴と成約進捗", icon: BriefcaseBusiness },
      { to: "/blank-pdf", label: "図面の帯替え", desc: "PDFから元付業者情報を消去", icon: FileStack },
    ],
  },
  {
    label: "設定",
    items: [{ to: "/admin", label: "検索・管理", desc: "収集とシステム設定", icon: Wrench }],
  },
];

// 検索・管理 is a local-only tool, so its section is hidden on deployed hosts.
const IS_LOCALHOST = ["localhost", "127.0.0.1", "::1", "[::1]"].includes(
  window.location.hostname,
);
const visibleSections = navSections.filter((s) => s.label !== "設定" || IS_LOCALHOST);


/**
 * Clerk hooks throw unless a ClerkProvider is mounted, so the account footer
 * lives in its own component and is only rendered when auth is configured.
 */
function NavAccount() {
  const { signOut } = useClerk();
  const { user, isLoaded } = useUser();

  const avatarLetter = (user?.primaryEmailAddress?.emailAddress || user?.fullName || "?")
    .charAt(0)
    .toUpperCase();

  return (
    <div className="border-t border-white/10 p-3">
      <div className="flex items-center gap-2.5 rounded-[4px] px-2 py-2">
        {isLoaded && user?.imageUrl ? (
          <img
            src={user.imageUrl}
            alt=""
            className="h-10 w-10 shrink-0 rounded-[10px] object-cover"
          />
        ) : (
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-[#5b3fc4] font-mono text-[15px] font-semibold text-white">
            {avatarLetter}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14.5px] font-medium leading-tight text-[#efe9dd]">
            {!isLoaded ? "読み込み中..." : user?.fullName || user?.username || "ログイン中"}
          </div>
          <div
            className="mt-1 truncate font-mono text-[12.5px] leading-tight text-[#7d7568]"
            title={user?.primaryEmailAddress?.emailAddress || ""}
          >
            {user?.primaryEmailAddress?.emailAddress || "—"}
          </div>
        </div>
        <button
          onClick={() => signOut({ redirectUrl: "/" })}
          title="ログアウト"
          aria-label="ログアウト"
          className="rounded-[4px] p-1.5 text-[#7d7568] transition-colors hover:bg-white/10 hover:text-[#f4efe6]"
        >
          <LogOut className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

export default function DashboardNav({ onNavClick }: { onNavClick?: () => void }) {
  const navigate = useNavigate();
  const summary = useQuery(api.matching.summary) ?? [];
  const total = summary.reduce((n, s) => n + s.total, 0);
  const unreadInquiries = (useQuery(api.inquiries.unreadCount) as { count?: number } | undefined)?.count ?? 0;

  return (
    <aside className="sidebar-surface z-20 flex h-full w-[260px] shrink-0 select-none flex-col overflow-y-auto">
      <div className="mx-4 mt-4 rounded-xl border border-white/[0.06] bg-white/[0.025] px-4 py-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.035)]">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center" aria-hidden>
            <svg viewBox="0 0 24 24" className="h-9 w-9 text-emerald-300" fill="currentColor">
              <path d="M11 11C10 6 7 3 3.500 3.500 2.500 6 4 10 8 12c1 .5 2 .2 3-1z" />
              <path d="M13 11c1-5 4-8 7.500-7.500C21.500 6 20 10 16 12c-1 .5-2 .2-3-1z" />
              <path d="M10.500 13.500C8 12.500 5 14 5 17c0 2.500 2.500 4 4.500 3 1.500-.8 2-3.500 1-6.500z" />
              <path d="M13.500 13.500c2.500-1 5.500.5 5.500 3.500 0 2.500-2.500 4-4.500 3-1.500-.8-2-3.500-1-6.500z" />
            </svg>
          </div>
          <h1 className="text-[21px] font-bold leading-none tracking-[-0.02em] text-white">
            Zephinder
          </h1>
        </div>
      </div>

      <div className="px-4 pt-4">
        <button
          type="button"
          data-tour="new-search"
          onClick={() => {
            navigate("/orders?new=1");
            onNavClick?.();
          }}
          className="group flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[var(--brand)] py-2.5 text-[14px] font-bold text-white shadow-[0_8px_18px_-10px_rgba(61,107,63,0.8)] transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] hover:bg-[var(--brand-hover)] active:scale-[0.98]"
        >
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white/15 transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-105">
            <Plus className="h-3.5 w-3.5" strokeWidth={2.5} />
          </span>
          新規検索を作成
        </button>
      </div>

      <nav className="flex-1 px-4 pb-5 pt-4">
        {visibleSections.map((section) => (
          <div key={section.label} className="pt-5 first:pt-0">
            <p className="mb-2 px-3 text-[11px] font-bold tracking-[0.14em] text-[#7f8980]">
              {section.label}
            </p>
            <div className="space-y-0.5">
              {section.items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  data-tour={`nav${item.to}`}
                  onClick={onNavClick}
                  title={item.desc}
                  className={({ isActive }) =>
                    `group relative flex items-center gap-2.5 rounded-lg px-3 py-2.5 transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] active:scale-[0.98] ${
                      isActive
                        ? "bg-white/[0.09] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.035)]"
                        : "text-[#c2c8c3] hover:bg-white/[0.05] hover:text-white"
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      {isActive && <span className="absolute -left-1 h-5 w-0.5 rounded-full bg-emerald-300" />}
                      <item.icon
                        className={`h-4 w-4 shrink-0 transition-colors duration-200 ${
                          isActive ? "text-emerald-300" : "text-[#8d978e] group-hover:text-[#d8dfd8]"
                        }`}
                        strokeWidth={1.8}
                        aria-hidden
                      />
                      <span className="flex-1 text-[14px] font-bold leading-tight">{item.label}</span>
                      {item.to === "/orders" && total > 0 && (
                        <span className="min-w-6 rounded-full bg-white/[0.1] px-1.5 py-0.5 text-center text-[11px] font-bold leading-none text-[#dce2dc]">
                          {total}
                        </span>
                      )}
                      {item.to === "/inquiries" && unreadInquiries > 0 && (
                        <span className="min-w-5 rounded-full bg-emerald-500 px-1.5 py-0.5 text-center text-[11px] font-bold leading-none text-white">
                          {unreadInquiries}
                        </span>
                      )}
                    </>
                  )}
                </NavLink>
              ))}
            </div>
          </div>
        ))}
      </nav>

      <div className="mx-4 border-t border-white/[0.08] py-3">
        <p className="mb-1 px-2 text-[10px] font-bold tracking-[0.14em] text-[#6e786f]">ユーティリティ</p>
        <button
          type="button"
          onClick={() => window.dispatchEvent(new Event("zephind:open-alert-settings"))}
          className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 py-2 text-left text-[12.5px] font-medium text-[#c2c8c3] transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] hover:bg-white/[0.06] hover:text-white"
        >
          <Bell className="h-3.5 w-3.5 shrink-0 text-[#8d978e]" strokeWidth={1.8} />
          <span>物件通知設定</span>
        </button>
        <button
          type="button"
          onClick={() => window.dispatchEvent(new Event("zephind:open-claude-connect"))}
          className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 py-2 text-left text-[12.5px] font-medium text-[#c2c8c3] transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] hover:bg-white/[0.06] hover:text-white"
        >
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#8d978e]" strokeWidth={1.8} />
          <span>Claude連携</span>
        </button>
        <button
          type="button"
          onClick={() => window.dispatchEvent(new Event("zephind:start-tour"))}
          className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 py-2 text-left text-[12.5px] font-medium text-[#8d978e] transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] hover:bg-white/[0.06] hover:text-white"
        >
          <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border border-current text-[9px] font-bold">?</span>
          <span>使い方ガイド</span>
        </button>
      </div>

      {isClerkEnabled ? (
        <NavAccount />
      ) : (
        <div className="border-t border-white/10 p-3">
          <div className="flex items-center gap-2.5 rounded-[4px] px-2 py-2">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-[#5b3fc4] font-mono text-[15px] font-semibold text-white">
              Z
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[14.5px] font-medium leading-tight text-[#efe9dd]">
                ローカルモード
              </div>
              <div className="mt-1 truncate font-mono text-[12.5px] leading-tight text-[#7d7568]">
                認証なしで実行中
              </div>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
