"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Bell,
  BookOpen,
  ChartColumn,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Factory,
  History,
  LayoutDashboard,
  Lock,
  Menu as MenuIcon,
  Monitor,
  Moon,
  Package,
  Plug,
  Plus,
  Receipt,
  ReceiptIndianRupee,
  ScrollText,
  Search,
  ShieldCheck,
  ShoppingCart,
  Sun,
  Tag,
  Truck,
  Users,
  Sparkles,
  Wallet,
  Warehouse,
  X,
  type LucideIcon,
  Store,
  CirclePlus,
  HandCoins,
  Settings,
  MessageCircle,
} from "lucide-react";
import { SignOut } from "@/components/sign-out";
import { Logo } from "@/ui/logo";
import { Menu } from "@/ui/menu";
import type { BadgeKey, IconName, NavGroup, NavItem } from "./nav";

const icons: Record<IconName, LucideIcon> = {
  dashboard: LayoutDashboard,
  chart: ChartColumn,
  cart: ShoppingCart,
  users: Users,
  tag: Tag,
  box: Package,
  factory: Factory,
  warehouse: Warehouse,
  truck: Truck,
  history: History,
  receipt: Receipt,
  wallet: Wallet,
  expense: ReceiptIndianRupee,
  lock: Lock,
  book: BookOpen,
  plug: Plug,
  shield: ShieldCheck,
  audit: ScrollText,
  sparkles: Sparkles,
  store: Store,
  plus: CirclePlus,
  coins: HandCoins,
  settings: Settings,
  chat: MessageCircle,
};
export type Attention = {
  label: string;
  hint: string;
  count: number;
  href: string;
  tone: "warn" | "danger" | "";
}[];
type Theme = "system" | "light" | "dark";

// <html data-theme> and <html data-sidebar> (set before paint) are the source of truth.
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((fn) => fn());
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
const persist = (key: string, value: string | null) => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* preference not persisted */
  }
};
const getTheme = (): Theme => {
  const t = document.documentElement.getAttribute("data-theme");
  return t === "light" || t === "dark" ? t : "system";
};
const setTheme = (next: Theme) => {
  if (next === "system") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", next);
  // Light is the default, so "system" has to be remembered explicitly.
  persist("skc-theme", next);
  notify();
};
const getCollapsed = () =>
  document.documentElement.getAttribute("data-sidebar") === "collapsed";
const setCollapsed = (collapsed: boolean) => {
  if (collapsed)
    document.documentElement.setAttribute("data-sidebar", "collapsed");
  else document.documentElement.removeAttribute("data-sidebar");
  persist("skc-sidebar", collapsed ? "collapsed" : null);
  notify();
};

function isActive(item: NavItem, path: string) {
  return [item.href, ...(item.match ?? [])].some(
    (r) => path === r || path.startsWith(r + "/"),
  );
}
function activeItem(groups: NavGroup[], path: string) {
  for (const g of groups)
    for (const item of g.items)
      if (isActive(item, path)) return { group: g.label, item };
  return null;
}
const badgeText = (n: number) => (n > 99 ? "99+" : String(n));

export function AppShell({
  user,
  groups,
  tabs,
  badges,
  attention,
  createLinks,
  searchScopes,
  children,
}: {
  user: { name: string; role: string };
  groups: NavGroup[];
  tabs: NavItem[];
  badges: Partial<Record<BadgeKey, number>>;
  attention: Attention;
  createLinks: { href: string; label: string }[];
  searchScopes: SearchScope[];
  children: React.ReactNode;
}) {
  const path = usePathname();
  const [drawer, setDrawer] = useState(false);
  const [palette, setPalette] = useState(false);
  const theme = useSyncExternalStore(
    subscribe,
    getTheme,
    () => "light" as Theme,
  );
  const collapsed = useSyncExternalStore(subscribe, getCollapsed, () => false);
  const current = activeItem(groups, path);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((p) => !p);
      } else if (e.key === "Escape") setDrawer(false);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const ThemeIcon = theme === "light" ? Sun : theme === "dark" ? Moon : Monitor;
  const role = user.role.charAt(0) + user.role.slice(1).toLowerCase();
  const alerts = attention.filter((a) => a.count > 0);

  return (
    <div className="app-shell" data-drawer={drawer ? "open" : "closed"}>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <aside className="sidebar" aria-label="Workspace navigation">
        <div className="sidebar-head">
          <Link
            href="/dashboard"
            className="brand"
            aria-label="SK Chicken overview"
          >
            <Logo size={34} label={!collapsed || drawer} />
          </Link>
          <button
            className="icon-button drawer-close"
            onClick={() => setDrawer(false)}
            aria-label="Close navigation"
            title="Close navigation"
          >
            <X size={18} />
          </button>
        </div>
        <nav aria-label="Main navigation" className="side-nav">
          {groups.map((g) => (
            <div key={g.label} className="nav-group">
              <p className="nav-label">{g.label}</p>
              {g.items.map((item) => {
                const Icon = icons[item.icon];
                const n = item.badge ? (badges[item.badge] ?? 0) : 0;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={
                      current?.item.href === item.href ? "page" : undefined
                    }
                    onClick={() => setDrawer(false)}
                    title={collapsed ? item.label : undefined}
                  >
                    <Icon size={17} aria-hidden="true" />
                    <span className="nav-text">{item.label}</span>
                    {n > 0 && (
                      <span
                        className="nav-badge"
                        aria-label={n + " need attention"}
                      >
                        {badgeText(n)}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <button
            className="icon-button collapse-toggle"
            onClick={() => setCollapsed(!collapsed)}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? (
              <ChevronsRight size={17} />
            ) : (
              <ChevronsLeft size={17} />
            )}
            <span className="nav-text">Collapse</span>
          </button>
        </div>
      </aside>
      <button
        className="scrim"
        aria-hidden="true"
        tabIndex={-1}
        onClick={() => setDrawer(false)}
      />
      <div className="content">
        <header className="topbar">
          <button
            className="icon-button menu-button"
            onClick={() => setDrawer(true)}
            aria-label="Open navigation"
            aria-expanded={drawer}
            title="Open navigation"
          >
            <MenuIcon size={18} />
          </button>
          <Link href="/" className="topbar-mark" aria-label="SK Chicken home">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/icons/icon-192.png" alt="" width={30} height={30} />
          </Link>
          <nav aria-label="Breadcrumb" className="breadcrumb">
            {current && current.group !== current.item.label && (
              <>
                <span>{current.group}</span>
                <ChevronRight size={14} aria-hidden="true" />
              </>
            )}
            <strong>{current?.item.label ?? "Workspace"}</strong>
          </nav>
          <div className="topbar-actions">
            <button
              className="search-trigger"
              onClick={() => setPalette(true)}
              aria-label="Search pages and records (Ctrl+K)"
              title="Search (Ctrl+K)"
            >
              <Search size={15} aria-hidden="true" />
              <span>Search…</span>
              <kbd>Ctrl K</kbd>
            </button>
            {createLinks.length > 0 && (
              <Menu
                label="Create new"
                className="new-menu"
                trigger={
                  <>
                    <Plus size={16} aria-hidden="true" />
                    <span>New</span>
                  </>
                }
              >
                {(close) => (
                  <>
                    <p className="menu-label">Create</p>
                    {createLinks.map((c) => (
                      <Link
                        key={c.href}
                        role="menuitem"
                        href={c.href}
                        onClick={close}
                      >
                        {c.label}
                      </Link>
                    ))}
                  </>
                )}
              </Menu>
            )}
            {attention.length > 0 && (
              <Menu
                label={
                  alerts.length
                    ? `Notifications: ${alerts.length} areas need attention`
                    : "Notifications"
                }
                className="bell"
                trigger={
                  <>
                    <Bell size={17} aria-hidden="true" />
                    {alerts.length > 0 && (
                      <span className="bell-dot" aria-hidden="true" />
                    )}
                  </>
                }
              >
                {(close) => (
                  <div className="notify-list">
                    <p className="menu-label">Needs attention</p>
                    {alerts.length === 0 && (
                      <p className="menu-empty">Nothing needs attention.</p>
                    )}
                    {alerts.map((a) => (
                      <Link
                        key={a.label}
                        role="menuitem"
                        href={a.href}
                        onClick={close}
                      >
                        <span className={"count " + a.tone}>
                          {badgeText(a.count)}
                        </span>
                        <span>
                          <strong>{a.label}</strong>
                          <small>{a.hint}</small>
                        </span>
                      </Link>
                    ))}
                  </div>
                )}
              </Menu>
            )}
            <button
              className="icon-button theme-toggle"
              onClick={() =>
                setTheme(
                  theme === "system"
                    ? "light"
                    : theme === "light"
                      ? "dark"
                      : "system",
                )
              }
              aria-label={"Theme: " + theme + ". Change theme"}
              title={"Theme: " + theme}
            >
              <ThemeIcon size={17} />
            </button>
            <Menu
              label="Account menu"
              className="profile"
              trigger={
                <span className="avatar" aria-hidden="true">
                  {user.name.slice(0, 1)}
                </span>
              }
            >
              {() => (
                <>
                  <div className="profile-head">
                    <strong>{user.name}</strong>
                    <small>{role}</small>
                  </div>
                  <button
                    type="button"
                    role="menuitem"
                    className="menu-theme"
                    onClick={() =>
                      setTheme(
                        theme === "system"
                          ? "light"
                          : theme === "light"
                            ? "dark"
                            : "system",
                      )
                    }
                  >
                    <ThemeIcon size={16} aria-hidden="true" />
                    Theme: {theme === "system" ? "auto" : theme}
                  </button>
                  <SignOut role="menuitem" />
                </>
              )}
            </Menu>
          </div>
        </header>
        <main id="main" className="main-content">
          {children}
        </main>
      </div>
      {tabs.length > 0 && (
        <nav className="tab-bar" aria-label="Quick navigation">
          {tabs.map((t) => {
            const Icon = icons[t.icon];
            return (
              <Link
                key={t.href}
                href={t.href}
                aria-current={
                  current?.item.href === t.href ? "page" : undefined
                }
              >
                {current?.item.href === t.href && (
                  <motion.span
                    layoutId="tab-pill"
                    className="tab-pill"
                    transition={{ type: "spring", stiffness: 520, damping: 38 }}
                  />
                )}
                <Icon size={19} aria-hidden="true" />
                <span>{t.label.split(" ")[0]}</span>
              </Link>
            );
          })}
        </nav>
      )}
      <AnimatePresence>
        {palette && (
          <CommandPalette
            key="palette"
            groups={groups}
            scopes={searchScopes}
            onClose={() => setPalette(false)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

export type SearchScope = {
  label: string;
  url: string;
  href: string;
  fields: string[];
  // Rows may carry their own href/kind (global search endpoint).
  limit?: number;
};
type Hit = {
  key: string;
  label: string;
  detail: string;
  href: string;
  group: string;
  icon?: IconName;
};

// Fuzzy page search plus record search over existing list endpoints (debounced, abortable).
function CommandPalette({
  groups,
  scopes,
  onClose,
}: {
  groups: NavGroup[];
  scopes: SearchScope[];
  onClose: () => void;
}) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [index, setIndex] = useState(0);
  const [records, setRecords] = useState<{ term: string; hits: Hit[] }>({
    term: "",
    hits: [],
  });
  const input = useRef<HTMLInputElement>(null);
  const term = q.trim();
  const pages = useMemo(() => {
    const t = term.toLowerCase();
    const all = groups.flatMap((g) =>
      g.items.map((i) => ({ ...i, group: g.label })),
    );
    if (!t) return all;
    const score = (s: string) => {
      s = s.toLowerCase();
      if (s.startsWith(t)) return 4;
      if (s.includes(t)) return 3;
      let j = 0;
      for (const ch of s) if (ch === t[j]) j++;
      return j === t.length ? 1 : 0;
    };
    return all
      .map((i) => ({
        i,
        s: Math.max(
          score(i.label) + 1,
          score(i.group + " " + (i.keywords ?? "")),
        ),
      }))
      .filter((x) => x.s >= 2)
      .sort((a, b) => b.s - a.s)
      .map((x) => x.i);
  }, [groups, term]);
  useEffect(() => input.current?.focus(), []);
  useEffect(() => {
    if (term.length < 2 || !scopes.length) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const results = await Promise.all(
        scopes.map(async (s) => {
          try {
            const r = await fetch(s.url + encodeURIComponent(term), {
              signal: controller.signal,
            });
            if (!r.ok) return [];
            const body = await r.json();
            const list: Record<string, unknown>[] = Array.isArray(body)
              ? body
              : [];
            return list.slice(0, s.limit ?? 4).map((row) => ({
              key: s.label + String(row.id),
              label: String(
                s.fields.map((f) => row[f]).find((v) => v) ?? row.id,
              ),
              detail: s.fields
                .slice(1)
                .map((f) => row[f])
                .filter(Boolean)
                .join(" · "),
              href:
                typeof row.href === "string" && row.href.startsWith("/")
                  ? row.href
                  : s.href + encodeURIComponent(String(row.id)),
              group: typeof row.kind === "string" ? row.kind : s.label,
            }));
          } catch {
            return [];
          }
        }),
      );
      if (!controller.signal.aborted)
        setRecords({ term, hits: results.flat() });
    }, 220);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [term, scopes]);
  const searching =
    term.length >= 2 && scopes.length > 0 && records.term !== term;
  const shown = term.length >= 2 && records.term === term ? records.hits : [];
  const hits: Hit[] = [
    ...pages.map((p) => ({
      key: p.href,
      label: p.label,
      detail: p.group,
      href: p.href,
      group: "Pages",
      icon: p.icon,
    })),
    ...shown,
  ];
  const go = useCallback(
    (href: string) => {
      onClose();
      router.push(href);
    },
    [onClose, router],
  );
  return (
    <motion.div
      className="overlay palette-backdrop"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.12 }}
      onMouseDown={onClose}
    >
      <motion.div
        className="palette"
        role="dialog"
        aria-modal="true"
        aria-label="Search pages and records"
        initial={{ opacity: 0, y: -8, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: -4 }}
        transition={{ type: "spring", stiffness: 520, damping: 42 }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="palette-input">
          <Search size={17} aria-hidden="true" />
          <input
            ref={input}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setIndex(0);
            }}
            placeholder="Search pages, customers, products, orders, invoices…"
            aria-label="Search pages and records"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={hits[index] ? "palette-" + index : undefined}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setIndex((i) => Math.min(i + 1, hits.length - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setIndex((i) => Math.max(i - 1, 0));
              } else if (e.key === "Enter" && hits[index]) go(hits[index].href);
              else if (e.key === "Escape") onClose();
            }}
          />
          {searching ? (
            <span className="spinner" role="status" aria-label="Searching" />
          ) : (
            <kbd>Esc</kbd>
          )}
        </div>
        <ul
          id="palette-list"
          role="listbox"
          className="palette-list"
          aria-label="Results"
        >
          {hits.map((h, n) => {
            const Icon = h.icon ? icons[h.icon] : Search;
            return (
              <li
                key={h.key}
                id={"palette-" + n}
                role="option"
                aria-selected={n === index}
                onMouseEnter={() => setIndex(n)}
                onClick={() => go(h.href)}
                className="palette-option"
                data-group={
                  n === 0 || hits[n - 1].group !== h.group ? h.group : undefined
                }
              >
                <Icon size={16} aria-hidden="true" />
                <span>{h.label}</span>
                <small>{h.detail}</small>
              </li>
            );
          })}
          {!hits.length && (
            <li className="palette-empty">No matching pages or records</li>
          )}
        </ul>
      </motion.div>
    </motion.div>
  );
}
