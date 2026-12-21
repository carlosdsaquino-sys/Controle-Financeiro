import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  BellRing,
  BookOpenCheck,
  ChevronRight,
  LayoutDashboard,
  LogOut,
  MapPin,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  ShieldCheck,
  Sun,
  Tags,
  Users,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type SyntheticEvent } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '@/context/auth';
import { useTheme } from '@/context/theme';
import NotificationsBell from '@/components/billing/NotificationsBell';
import BillingSummaryPopup from '@/components/billing/BillingSummaryPopup';
import { accentStyles, type Accent } from '@/lib/accents';
import AdminBootstrapCard from '@/components/auth/AdminBootstrapCard';

interface NavItem {
  to: string;
  icon: typeof LayoutDashboard;
  label: string;
  accent: Accent;
}

const navItems: NavItem[] = [
  { to: '/', icon: LayoutDashboard, label: 'Dashboard', accent: 'blue' },
  { to: '/lancamentos', icon: BookOpenCheck, label: 'Lançamentos', accent: 'orange' },
  { to: '/avisos', icon: BellRing, label: 'Avisos e Cobranças', accent: 'purple' },
  { to: '/equipes', icon: Users, label: 'Equipes', accent: 'cyan' },
  { to: '/categorias', icon: Tags, label: 'Categorias', accent: 'green' },
  { to: '/locais', icon: MapPin, label: 'Locais', accent: 'cyan' },
  { to: '/relatorios', icon: BarChart3, label: 'Relatórios', accent: 'purple' },
];

const settingsNav: NavItem[] = [
  { to: '/configuracoes', icon: Settings, label: 'Configurações', accent: 'blue' },
];

const SIDEBAR_COLLAPSED_KEY = 'sidebar-collapsed';
const DESKTOP_QUERY = '(min-width: 1024px)';

const TOOLTIP_CLASSES =
  'pointer-events-none absolute left-full top-1/2 z-[100] ml-2 -translate-y-1/2 translate-x-1 scale-95 whitespace-nowrap rounded-md bg-ink-800/95 px-2 py-1 text-[11px] font-medium text-ink-50 opacity-0 shadow-soft transition-all duration-200 [transition-delay:120ms] group-hover:translate-x-0 group-hover:scale-100 group-hover:opacity-100 group-focus-within:translate-x-0 group-focus-within:scale-100 group-focus-within:opacity-100';

const HOVER_PANEL_CLASSES =
  'pointer-events-auto fixed z-[100] flex min-w-[9.5rem] items-center gap-2.5 rounded-lg border border-ink-200/80 bg-white px-2.5 py-2 text-[13px] font-medium text-ink-800 shadow-soft transition-[opacity,transform] duration-200 ease-out [transition-delay:120ms] before:absolute before:right-full before:top-1/2 before:h-4 before:w-5 before:-translate-y-1/2 before:content-[""] dark:border-line dark:bg-ink-800 dark:text-ink-100';

interface HoverPanelState {
  item: NavItem;
  isActive: boolean;
  top: number;
  left: number;
  visible: boolean;
}

function readStoredCollapsed(): boolean {
  if (typeof window === 'undefined') return false;
  return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1';
}

export default function AppLayout() {
  const { profile, signOut } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(readStoredCollapsed);
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window === 'undefined' ? true : window.matchMedia(DESKTOP_QUERY).matches,
  );
  const [hoverPanel, setHoverPanel] = useState<HoverPanelState | null>(null);
  const hoverCloseTimer = useRef<number | null>(null);
  const hoverShowTimer = useRef<number | null>(null);
  const hoverAnchor = useRef<HTMLElement | null>(null);
  const hasHoverPanel = hoverPanel !== null;

  // Persist preference in the browser
  useEffect(() => {
    window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, collapsed ? '1' : '0');
  }, [collapsed]);

  // Track desktop vs mobile breakpoint
  useEffect(() => {
    const mq = window.matchMedia(DESKTOP_QUERY);
    const sync = () => setIsDesktop(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const collapsedView = collapsed && isDesktop;

  // Close mobile drawer and collapsed hover panel on route change
  useEffect(() => {
    setMobileOpen(false);
    setHoverPanel(null);
  }, [location.pathname]);

  // Collapsing the sidebar removes the hover panel
  useEffect(() => {
    if (!collapsedView) setHoverPanel(null);
  }, [collapsedView]);

  // Keep the fixed panel aligned with its icon while the page or nav scrolls
  useEffect(() => {
    if (!hasHoverPanel) return;
    const sync = () => {
      const target = hoverAnchor.current;
      if (!target || !target.isConnected) {
        setHoverPanel(null);
        return;
      }
      const rect = target.getBoundingClientRect();
      if (rect.bottom < 0 || rect.top > window.innerHeight) {
        setHoverPanel(null);
        return;
      }
      const sidebar = target.closest('aside')?.getBoundingClientRect();
      setHoverPanel((current) =>
        current
          ? {
              ...current,
              top: rect.top + rect.height / 2,
              left: (sidebar?.right ?? rect.right) + 8,
            }
          : current,
      );
    };
    window.addEventListener('scroll', sync, true);
    window.addEventListener('resize', sync);
    return () => {
      window.removeEventListener('scroll', sync, true);
      window.removeEventListener('resize', sync);
    };
  }, [hasHoverPanel]);

  useEffect(
    () => () => {
      if (hoverCloseTimer.current !== null) window.clearTimeout(hoverCloseTimer.current);
      if (hoverShowTimer.current !== null) window.clearTimeout(hoverShowTimer.current);
    },
    [],
  );

  function clearHoverCloseTimer() {
    if (hoverCloseTimer.current !== null) {
      window.clearTimeout(hoverCloseTimer.current);
      hoverCloseTimer.current = null;
    }
  }

  function clearHoverShowTimer() {
    if (hoverShowTimer.current !== null) {
      window.clearTimeout(hoverShowTimer.current);
      hoverShowTimer.current = null;
    }
  }

  function scheduleHoverClose() {
    clearHoverCloseTimer();
    // Keep the panel steady while the pointer crosses the gap, then fade it out.
    hoverCloseTimer.current = window.setTimeout(() => {
      setHoverPanel((current) => (current ? { ...current, visible: false } : current));
      hoverCloseTimer.current = window.setTimeout(() => setHoverPanel(null), 200);
    }, 100);
  }

  function showHoverPanel(item: NavItem, target: HTMLElement, isActive: boolean) {
    if (!collapsedView) return;
    clearHoverCloseTimer();
    hoverAnchor.current = target;
    const rect = target.getBoundingClientRect();
    const sidebar = target.closest('aside')?.getBoundingClientRect();
    setHoverPanel((current) => ({
      item,
      isActive,
      top: rect.top + rect.height / 2,
      left: (sidebar?.right ?? rect.right) + 8,
      visible: current?.visible ?? false,
    }));
    clearHoverShowTimer();
    // A short delay lets React commit the panel before the enter transition starts
    hoverShowTimer.current = window.setTimeout(() => {
      setHoverPanel((current) => (current ? { ...current, visible: true } : current));
      hoverShowTimer.current = null;
    }, 30);
  }

  function hideHoverPanel() {
    clearHoverShowTimer();
    scheduleHoverClose();
  }

  function handlePanelEnter() {
    clearHoverCloseTimer();
    setHoverPanel((current) => (current ? { ...current, visible: true } : current));
  }

  function handleHoverEnter(event: SyntheticEvent<HTMLElement>, item: NavItem, isActive: boolean) {
    showHoverPanel(item, event.currentTarget, isActive);
  }

  function renderHoverPanel() {
    if (!hoverPanel || !collapsedView) return null;
    const { item, isActive, top, left, visible } = hoverPanel;
    const style = accentStyles[item.accent];
    const Icon = item.icon;

    return createPortal(
      <NavLink
        to={item.to}
        end={item.to === '/'}
        aria-hidden="true"
        tabIndex={-1}
        onClick={() => {
          setMobileOpen(false);
          setHoverPanel(null);
        }}
        onMouseEnter={handlePanelEnter}
        onMouseLeave={hideHoverPanel}
        className={`${HOVER_PANEL_CLASSES} ${
          isActive ? 'bg-ink-100/80 text-ink-900 dark:bg-primary-500 dark:text-white' : ''
        } ${visible ? 'opacity-100' : 'opacity-0'}`}
        style={{
          top,
          left,
          transform: `translateY(-50%) ${visible ? 'translateX(0) scale(1)' : 'translateX(8px) scale(.95)'}`,
          transitionDelay: visible ? '120ms' : '0ms',
        }}
      >
        {isActive && (
          <span className={`absolute left-0 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-full ${style.bar}`} />
        )}
        <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${isActive ? style.tile : 'bg-transparent'}`}>
          <Icon className={`h-4 w-4 ${style.text}`} />
        </span>
        <span className="whitespace-nowrap">{item.label}</span>
        {isActive && <ChevronRight className={`h-3.5 w-3.5 shrink-0 ${style.text}`} />}
      </NavLink>,
      document.body,
    );
  }

  async function handleSignOut() {
    await signOut();
    navigate('/login', { replace: true });
  }

  const handleToggle = useCallback(() => {
    if (isDesktop) {
      setCollapsed((value) => !value);
    } else {
      setMobileOpen((value) => !value);
    }
  }, [isDesktop]);

  function renderNavItem({ to, icon: Icon, label, accent }: NavItem) {
    const style = accentStyles[accent];
    return (
      <NavLink
        key={to}
        to={to}
        end={to === '/'}
        aria-label={label}
        onClick={() => setMobileOpen(false)}
        onMouseEnter={(event) => handleHoverEnter(event, { to, icon: Icon, label, accent }, event.currentTarget.getAttribute('aria-current') === 'page')}
        onMouseLeave={hideHoverPanel}
        onFocus={(event) => handleHoverEnter(event, { to, icon: Icon, label, accent }, event.currentTarget.getAttribute('aria-current') === 'page')}
        onBlur={hideHoverPanel}
        className={({ isActive }) =>
          `group app-nav-item relative flex shrink-0 items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/30 ${
            collapsedView ? 'w-full justify-center overflow-visible px-2' : 'overflow-hidden'
          } ${
            isActive
              ? 'app-nav-item-active bg-ink-100/70 text-ink-900 dark:bg-primary-500 dark:text-white'
              : 'text-ink-600 hover:bg-ink-100/50 hover:text-ink-900 dark:text-ink-200 dark:hover:bg-primary-500/15 dark:hover:text-ink-50'
          }`
        }
      >
        {({ isActive }) => (
          <>
            {isActive && <span className={`app-nav-bar absolute left-0 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-full ${style.bar}`} />}
            <span
              className={`app-nav-tile grid h-8 w-8 shrink-0 place-items-center rounded-lg transition-colors duration-150 ${
                isActive ? style.tile : 'bg-transparent'
              }`}
            >
              <Icon className={`app-nav-icon h-4 w-4 ${style.text}`} />
            </span>
            {!collapsedView && <span className="flex-1 truncate">{label}</span>}
            {!collapsedView && isActive && <ChevronRight className={`app-nav-chevron h-3.5 w-3.5 shrink-0 ${style.text}`} />}
          </>
        )}
      </NavLink>
    );
  }

  const initials = (profile?.full_name || profile?.id || 'U').slice(0, 2).toUpperCase();
  const displayName = profile?.full_name || 'Usuário';

  const sidebar = (
    <div className="app-sidebar flex h-full flex-col bg-white/95 backdrop-blur-xl dark:bg-sidebar">
      <div
        className={`app-sidebar-divider flex h-[68px] shrink-0 items-center border-b border-ink-200/60 dark:border-line ${
          collapsedView ? 'justify-center px-2' : 'gap-2.5 px-4'
        }`}
      >
        <div className={`flex min-w-0 items-center gap-2.5 ${collapsedView ? '' : 'flex-1'}`}>
          {collapsedView ? (
            <button
              type="button"
              onClick={handleToggle}
              aria-label="Expandir menu"
              aria-describedby="nav-tooltip-logo"
              className="group relative grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-primary-500 via-report-500 to-info-500 dark:from-primary-500 dark:via-primary-600 dark:to-primary-500 text-white shadow-sm transition-transform duration-200 hover:scale-105 focus:outline-none focus:ring-4 focus:ring-primary-500/20"
            >
              <img src="/logo-zuno.png" alt="" aria-hidden="true" className="h-9 w-9 rounded-xl object-contain" />
              <span className="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full border-2 border-white bg-positive-400 dark:border-ink-900" />
              <span role="tooltip" id="nav-tooltip-logo" className={TOOLTIP_CLASSES}>
                Expandir menu
              </span>
            </button>
          ) : (
            <span className="relative grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-primary-500 via-report-500 to-info-500 dark:from-primary-500 dark:via-primary-600 dark:to-primary-500 text-white shadow-sm">
              <img src="/logo-zuno.png" alt="ZUNO" className="h-9 w-9 rounded-xl object-contain" />
              <span className="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full border-2 border-white bg-positive-400 dark:border-ink-900" />
            </span>
          )}
          {!collapsedView && (
            <div className="min-w-0 flex-1">
              <p className="app-sidebar-title truncate font-display text-[13px] font-semibold leading-tight text-ink-900 dark:text-white">
                ZUNO
              </p>
              <p className="app-sidebar-subtitle truncate text-[11px] leading-tight text-ink-400 dark:text-ink-500">
                Controle Financeiro
              </p>
            </div>
          )}
        </div>

        {!collapsedView && (
          <button
            type="button"
            onClick={handleToggle}
            title="Recolher menu"
            aria-label="Recolher menu"
            className="app-sidebar-icon-btn icon-btn h-8 w-8 shrink-0"
          >
            <PanelLeftClose className="h-4 w-4" />
          </button>
        )}
      </div>

      <nav className="scroll-thin flex-1 overflow-y-auto px-2.5 py-3.5">
        {!collapsedView && <p className="app-sidebar-label section-label px-2.5 pb-1 text-[10px] tracking-[0.14em]">Visão geral</p>}
        <div className="space-y-0.5">{navItems.map(renderNavItem)}</div>

        <div className="app-sidebar-divider mx-1.5 my-3 h-px bg-ink-200/60 dark:bg-line" />

        {!collapsedView && <p className="app-sidebar-label section-label px-2.5 pb-1 text-[10px] tracking-[0.14em]">Sistema</p>}
        <div className="space-y-0.5">
          {profile?.role === 'admin' &&
            renderNavItem({
              to: '/configuracoes/usuarios',
              icon: ShieldCheck,
              label: 'Usuários',
              accent: 'green',
            })}
          {settingsNav.map(renderNavItem)}
        </div>

        {!collapsedView && profile?.role === 'consulta' && (
          <div className="app-sidebar-notice mx-1.5 mt-4 rounded-lg border border-info-200/60 bg-info-50/60 px-2.5 py-2 text-[11px] leading-relaxed text-info-700 dark:border-primary-500/30 dark:bg-primary-500/10 dark:text-ink-200">
            Perfil somente consulta
          </div>
        )}
      </nav>

      <div className="app-sidebar-divider border-t border-ink-200/60 p-2.5 dark:border-line">
        <div
          className={`flex items-center transition-all duration-300 ${
            collapsedView ? 'flex-col gap-1.5' : 'gap-2.5 px-1.5 py-1'
          }`}
        >
          <span
            aria-label={`Perfil do usuário: ${displayName}`}
            aria-describedby={collapsedView ? 'nav-tooltip-profile' : undefined}
            tabIndex={collapsedView ? 0 : -1}
            className="group relative grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-report-500 to-primary-500 dark:from-primary-600 dark:to-primary-500 text-[10px] font-bold text-white focus:outline-none focus:ring-4 focus:ring-primary-500/20"
          >
            {initials}
            {collapsedView && (
              <span role="tooltip" id="nav-tooltip-profile" className={TOOLTIP_CLASSES}>
                {displayName}
              </span>
            )}
          </span>
          {!collapsedView && (
            <div className="min-w-0 flex-1">
              <p className="app-sidebar-name truncate text-[12.5px] font-semibold leading-tight text-ink-800 dark:text-ink-100">
                {displayName}
              </p>
              <p className="app-sidebar-role truncate text-[10.5px] capitalize leading-tight text-ink-400 dark:text-ink-500">
                {profile?.role || 'Administrador'}
              </p>
            </div>
          )}
          <button
            onClick={handleSignOut}
            aria-label="Sair"
            aria-describedby={collapsedView ? 'nav-tooltip-logout' : undefined}
            className="app-sidebar-icon-btn group relative icon-btn h-8 w-8 shrink-0 hover:text-danger-600 focus:ring-primary-500/20 dark:hover:text-danger-400"
          >
            <LogOut className="h-3.5 w-3.5" />
            {collapsedView && (
              <span role="tooltip" id="nav-tooltip-logout" className={TOOLTIP_CLASSES}>
                Sair
              </span>
            )}
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen">
      {renderHoverPanel()}

      {/* Resumo de pendências exibido uma vez por sessão autenticada */}
      <BillingSummaryPopup />

      {/* Desktop sidebar */}
      <aside
        className={`app-sidebar-shell fixed inset-y-0 left-0 z-30 hidden border-r border-ink-200/60 bg-white/95 backdrop-blur-xl transition-[width] duration-300 ease-in-out dark:border-line dark:bg-sidebar lg:block ${
          collapsedView ? 'lg:w-[72px]' : 'lg:w-64'
        }`}
      >
        {sidebar}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div
            className="absolute inset-0 bg-ink-950/60 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="app-sidebar-shell absolute inset-y-0 left-0 w-[264px] max-w-[85vw] animate-fade-up border-r border-ink-200/60 shadow-2xl dark:border-line">
            <button
              onClick={() => setMobileOpen(false)}
              title="Fechar menu"
              aria-label="Fechar menu"
              className="icon-btn absolute right-3 top-5 z-10"
            >
              <X className="h-5 w-5" />
            </button>
            {sidebar}
          </aside>
        </div>
      )}

      <div className={`transition-[padding] duration-300 ease-in-out ${collapsedView ? 'lg:pl-[72px]' : 'lg:pl-64'}`}>
        <header className="sticky top-0 z-20 flex h-[68px] items-center gap-2 border-b border-ink-200/70 bg-white/75 px-3 backdrop-blur-xl dark:border-line dark:bg-ink-950/75 sm:gap-3 sm:px-6">
          {/* Mobile drawer open (the collapse/expand control lives inside the sidebar) */}
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            title="Abrir menu"
            aria-label="Abrir menu"
            className="icon-btn lg:hidden"
          >
            <PanelLeftOpen className="h-[18px] w-[18px]" />
          </button>

          <div className="hidden min-w-0 items-center gap-2.5 text-sm text-ink-400 dark:text-ink-500 sm:flex">
            <span className="h-2 w-2 shrink-0 rounded-full bg-positive-500 shadow-[0_0_0_4px_rgb(var(--color-positive-500)/0.12)]" />
            <span className="truncate">Painel financeiro</span>
          </div>
          <div className="min-w-0 flex-1" />
          <NotificationsBell />
          <button
            onClick={toggleTheme}
            title={theme === 'dark' ? 'Modo claro' : 'Modo escuro'}
            className="icon-btn shrink-0"
          >
            {theme === 'dark' ? <Sun className="h-[18px] w-[18px] text-expense-400" /> : <Moon className="h-[18px] w-[18px]" />}
          </button>
          <div className="hidden h-7 w-px bg-ink-200 dark:bg-line sm:block" />
          <div className="hidden min-w-0 items-center gap-2.5 sm:flex">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-report-500 to-primary-500 dark:from-primary-600 dark:to-primary-500 text-[11px] font-bold text-white">
              {initials}
            </span>
            <div className="min-w-0 leading-tight">
              <p className="text-[11px] text-ink-400 dark:text-ink-500">Bem-vindo(a)</p>
              <p className="max-w-[180px] truncate text-sm font-semibold text-ink-800 dark:text-ink-100 xl:max-w-[260px]">{displayName}</p>
            </div>
          </div>
        </header>

        <main
          key={location.pathname}
          className="@container mx-auto w-full min-w-0 max-w-[1760px] animate-fade-up px-4 py-4 sm:px-6 sm:py-6 lg:px-8 lg:py-8 2xl:max-w-[1880px]"
        >
          {profile && <AdminBootstrapCard profile={profile} />}
          <Outlet />
        </main>
      </div>
    </div>
  );
}
