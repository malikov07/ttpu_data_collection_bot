import clsx from "clsx";
import {
  Activity,
  Award,
  CalendarCheck,
  GraduationCap,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  ShieldCheck,
  UsersRound,
  X,
  type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { LANGS, useI18n, type MessageKey } from "../i18n";
import { useLogout, useUser } from "../lib/auth";
import { Avatar, IconButton } from "./ui";

interface NavItem {
  to: string;
  label: MessageKey;
  icon: LucideIcon;
  /** Shown to tutors too (scoped to their groups); the rest is for admins only. */
  managers?: boolean;
}

const MAIN: NavItem[] = [
  { to: "/", label: "nav.dashboard", icon: LayoutDashboard },
  { to: "/students", label: "nav.students", icon: GraduationCap },
  { to: "/certificates", label: "nav.certificates", icon: Award },
  { to: "/attendance", label: "nav.attendance", icon: CalendarCheck },
  { to: "/groups", label: "nav.groups", icon: UsersRound },
];
/** Phone tab bar: the everyday pages; everything else is behind "Menu". */
const TABS = MAIN.filter((i) => i.to !== "/certificates");
const ADMIN: NavItem[] = [
  { to: "/accounts", label: "nav.accounts", icon: ShieldCheck, managers: true },
  { to: "/activity", label: "nav.activity", icon: Activity },
  { to: "/settings", label: "nav.settings", icon: Settings },
];

const COLLAPSED_KEY = "ttpu.sidebar.collapsed";

/** Desktop sidebar: full or icons only. Remembered per browser. */
function useCollapsed(): [boolean, () => void] {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(COLLAPSED_KEY) === "1";
    } catch {
      return false;
    }
  });
  const toggle = useCallback(() => setCollapsed((c) => !c), []);
  useEffect(() => {
    try {
      localStorage.setItem(COLLAPSED_KEY, collapsed ? "1" : "0");
    } catch {
      /* private mode: just not remembered */
    }
  }, [collapsed]);
  return [collapsed, toggle];
}

function Logo({ collapsed }: { collapsed?: boolean }) {
  const { t } = useI18n();
  return (
    <div className={clsx("flex items-center gap-3", collapsed ? "justify-center" : "px-2")}>
      <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/20" title={collapsed ? t("app.name") : undefined}>
        <GraduationCap className="size-5 text-white" />
      </div>
      {!collapsed && (
        <div className="min-w-0 leading-tight">
          <p className="line-clamp-2 text-sm font-semibold text-white">{t("app.name")}</p>
          <p className="truncate text-[11px] text-brand-200">TTPU</p>
        </div>
      )}
    </div>
  );
}

function NavGroup({ items, onNavigate, collapsed }: { items: NavItem[]; onNavigate?: () => void; collapsed?: boolean }) {
  const { t } = useI18n();
  return (
    <ul className="space-y-0.5">
      {items.map(({ to, label, icon: Icon }) => (
        <li key={to}>
          <NavLink
            to={to}
            end={to === "/"}
            onClick={onNavigate}
            title={collapsed ? t(label) : undefined}
            className={({ isActive }) =>
              clsx(
                "group flex items-center gap-3 rounded-lg py-2 text-sm font-medium transition-colors",
                collapsed ? "justify-center px-0" : "px-3",
                isActive ? "bg-white/12 text-white" : "text-brand-100 hover:bg-white/6 hover:text-white",
              )
            }
          >
            <Icon className="size-[18px] shrink-0 opacity-90" />
            <span className={clsx(collapsed && "sr-only")}>{t(label)}</span>
          </NavLink>
        </li>
      ))}
    </ul>
  );
}

function Sidebar({ onNavigate, collapsed, onToggle }: { onNavigate?: () => void; collapsed?: boolean; onToggle?: () => void }) {
  const { t, lang, setLang } = useI18n();
  const user = useUser();
  const logout = useLogout();
  const nextLang = LANGS[(LANGS.findIndex((l) => l.code === lang) + 1) % LANGS.length];
  return (
    <div className={clsx("relative flex h-full flex-col bg-brand-900 py-5", collapsed ? "px-2.5" : "px-3")}>
      <div className={clsx("flex gap-2", collapsed ? "flex-col items-center gap-3" : "items-center")}>
        <div className="min-w-0 flex-1">
          <Logo collapsed={collapsed} />
        </div>
        {onToggle && (
          <button
            type="button"
            onClick={onToggle}
            title={`${t(collapsed ? "nav.expand" : "nav.collapse")} (Ctrl+B)`}
            aria-label={t(collapsed ? "nav.expand" : "nav.collapse")}
            aria-expanded={!collapsed}
            className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-white/8 text-brand-100 ring-1 ring-white/15 transition-colors hover:bg-white/20 hover:text-white focus-visible:ring-2 focus-visible:ring-white/60 focus-visible:outline-none"
          >
            {collapsed ? <PanelLeftOpen className="size-[18px]" /> : <PanelLeftClose className="size-[18px]" />}
          </button>
        )}
      </div>
      <nav className="mt-7 flex-1 space-y-6 overflow-x-hidden overflow-y-auto">
        <NavGroup items={MAIN} onNavigate={onNavigate} collapsed={collapsed} />
        {user.can_manage_accounts && (
          <div>
            {collapsed ? (
              <div className="mx-2 mb-3 border-t border-white/10" />
            ) : (
              <p className="mb-2 px-3 text-[11px] font-semibold tracking-wider text-brand-300 uppercase">{t("nav.section_admin")}</p>
            )}
            <NavGroup items={ADMIN.filter((i) => user.is_admin || i.managers)} onNavigate={onNavigate} collapsed={collapsed} />
          </div>
        )}
      </nav>

      {collapsed ? (
        <div className="mt-4 flex flex-col items-center gap-1.5 border-t border-white/10 pt-4">
          <button
            type="button"
            onClick={() => setLang(nextLang.code)}
            title={`${t("menu.language")}: ${nextLang.code.toUpperCase()}`}
            className="mb-1 flex h-7 w-10 items-center justify-center rounded-md bg-white/10 text-xs font-semibold text-white hover:bg-white/20"
          >
            {lang.toUpperCase()}
          </button>
          <div title={`${user.name || user.username} · ${t(`role.${user.role}`)}`}>
            <Avatar name={user.name || user.username} size="sm" />
          </div>
          <NavLink
            to="/password"
            title={t("nav.password")}
            aria-label={t("nav.password")}
            className="inline-flex size-9 items-center justify-center rounded-lg text-brand-200 hover:bg-white/10 hover:text-white"
          >
            <KeyRound className="size-4" />
          </NavLink>
          <IconButton label={t("action.sign_out")} onClick={logout} className="text-brand-200 hover:bg-white/10 hover:text-white">
            <LogOut className="size-4" />
          </IconButton>
        </div>
      ) : (
        <div className="mt-4 space-y-3 border-t border-white/10 pt-4">
          <div className="flex rounded-lg bg-white/5 p-0.5" role="group" aria-label={t("menu.language")}>
            {LANGS.map((l) => (
              <button
                key={l.code}
                type="button"
                onClick={() => setLang(l.code)}
                className={clsx(
                  "flex-1 rounded-md py-1 text-xs font-medium transition-colors",
                  lang === l.code ? "bg-white text-brand-900 shadow-sm" : "text-brand-100 hover:text-white",
                )}
              >
                {l.code.toUpperCase()}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-3 rounded-lg px-2 py-1.5">
            <Avatar name={user.name || user.username} size="sm" />
            <div className="min-w-0 flex-1 leading-tight">
              <p className="truncate text-[13px] font-medium text-white">{user.name || user.username}</p>
              <p className="truncate text-[11px] text-brand-200">{t(`role.${user.role}`)} · {user.username}</p>
            </div>
            <NavLink
              to="/password"
              onClick={onNavigate}
              title={t("nav.password")}
              aria-label={t("nav.password")}
              className="inline-flex size-9 items-center justify-center rounded-lg text-brand-200 hover:bg-white/10 hover:text-white"
            >
              <KeyRound className="size-4" />
            </NavLink>
            <IconButton label={t("action.sign_out")} onClick={logout} className="text-brand-200 hover:bg-white/10 hover:text-white">
              <LogOut className="size-4" />
            </IconButton>
          </div>
        </div>
      )}
    </div>
  );
}

export function Layout() {
  const [open, setOpen] = useState(false);
  const [collapsed, toggleCollapsed] = useCollapsed();
  // Ctrl+B (⌘B) folds the menu, as in most editors — not while typing in a field.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "b") return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName))) return;
      e.preventDefault();
      toggleCollapsed();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleCollapsed]);
  const location = useLocation();
  const { t } = useI18n();
  useEffect(() => setOpen(false), [location.pathname]);

  return (
    <div className="min-h-screen">
      <aside className={clsx("fixed inset-y-0 left-0 z-30 hidden transition-[width] duration-200 lg:block", collapsed ? "w-[72px]" : "w-64")}>
        <Sidebar collapsed={collapsed} onToggle={toggleCollapsed} />
      </aside>

      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="animate-fade-in absolute inset-0 bg-slate-900/50" onClick={() => setOpen(false)} />
          <div className="animate-slide-in absolute inset-y-0 left-0 w-72">
            <Sidebar onNavigate={() => setOpen(false)} />
          </div>
          <IconButton label={t("action.close")} onClick={() => setOpen(false)} className="absolute top-4 left-[19rem] text-white hover:bg-white/10">
            <X className="size-5" />
          </IconButton>
        </div>
      )}

      <div className={clsx("transition-[padding] duration-200", collapsed ? "lg:pl-[72px]" : "lg:pl-64")}>
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur lg:hidden">
          <IconButton label="Menu" onClick={() => setOpen(true)}>
            <Menu className="size-5" />
          </IconButton>
          <span className="text-sm font-semibold">{t("app.name")}</span>
        </header>
        {/* With the menu folded away the pages get more room. */}
        <main
          className={clsx(
            "mx-auto w-full px-4 pt-6 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:px-6 lg:py-10",
            collapsed ? "max-w-[100rem] lg:px-8" : "max-w-7xl lg:px-10",
          )}
        >
          <Outlet />
        </main>
      </div>

      <BottomTabs onMenu={() => setOpen(true)} />
    </div>
  );
}

/** App-style tab bar on phones and tablets (the sidebar takes over on desktop). */
function BottomTabs({ onMenu }: { onMenu: () => void }) {
  const { t } = useI18n();
  const item = "flex flex-1 flex-col items-center justify-center gap-1 pt-2 pb-1.5 text-[11px] font-medium transition-colors";
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_16px_rgba(15,23,42,0.06)] backdrop-blur lg:hidden">
      <div className="mx-auto flex max-w-xl">
        {TABS.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            end={to === "/"}
            className={({ isActive }) => clsx(item, isActive ? "text-brand-700" : "text-slate-500 active:text-slate-900")}
          >
            {({ isActive }) => (
              <>
                <span className={clsx("flex h-7 w-12 items-center justify-center rounded-full transition-colors", isActive && "bg-brand-100")}>
                  <Icon className="size-5" />
                </span>
                <span className="max-w-full truncate px-0.5">{t(label)}</span>
              </>
            )}
          </NavLink>
        ))}
        <button type="button" onClick={onMenu} className={clsx(item, "text-slate-500 active:text-slate-900")}>
          <span className="flex h-7 w-12 items-center justify-center rounded-full">
            <Menu className="size-5" />
          </span>
          <span>{t("nav.more")}</span>
        </button>
      </div>
    </nav>
  );
}
