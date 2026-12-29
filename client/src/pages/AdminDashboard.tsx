import { ABOUT_EDITORIAL_SLUG, ABOUT_INTRO_TITLE, ABOUT_INTRO_CONTENT } from "@shared/aboutIntro";
import ArchiveAdmin from "@/components/ArchiveAdmin";
import ArchiveRequests from "@/components/ArchiveRequests";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import {
  Shield,
  Users,
  FileText,
  Mail,
  PenLine,
  LogOut,
  Crown,
  UserCheck,
  UserX,
  Trash2,
  Check,
  Save,
  Pin,
  Lock,
  Unlock,
  Gavel,
  Eye,
  Settings,
  MessageSquare,
  ShoppingBag,
  Globe2,
  Activity,
  Star,
  Image as ImageIcon,
  Copy,
  CheckCircle,
  X,
  ExternalLink,
  Bot,
  KeyRound,
  RefreshCw,
  Power,
  Ban,
  Search,
  ChevronDown,
  Plus,
  ArrowLeft,
} from "lucide-react";
import { useState, useEffect, useRef } from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";
import {
  NEWS_CATEGORIES,
  DEFAULT_NEWS_CATEGORY,
  type NewsCategory,
} from "@shared/newsCategories";
import RichTextEditor from "@/components/RichTextEditor";
import { createNewsArticlePath } from "@shared/newsSlugs";
import { useAuth } from "@/_core/hooks/useAuth";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import "./adminDashboard.css";

type Tab =
  | "users"
  | "pages"
  | "messages"
  | "archive-requests"
  | "articles"
  | "news"
  | "shop"
  | "world"
  | "automation"
  | "settings"
  | "logs";

const DASHBOARD_TABS: Tab[] = [
  "users",
  "pages",
  "messages",
  "archive-requests",
  "articles",
  "news",
  "shop",
  "world",
  "automation",
  "settings",
  "logs",
];

function getInitialDashboardTab(): Tab {
  if (typeof window === "undefined") return "users";
  const tab = new URLSearchParams(window.location.search).get("tab");
  return DASHBOARD_TABS.includes(tab as Tab) ? (tab as Tab) : "users";
}

type WorldProfileForm = {
  profileId: string;
  officialName: string;
  displayName: string;
  population: string;
  region: string;
  alliance: string;
  militaryStrength: string;
  rulingParty: string;
  communistParty: string;
  communistPartyUrl: string;
  researchTitle: string;
  researchUrl: string;
  description: string;
};

export default function AdminDashboard() {
  const [, navigate] = useLocation();
  const { user, loading: authLoading, logout: logoutWebsite } = useAuth();
  const isSsoAdmin = user?.role === "admin";
  const [activeTab, setActiveTab] = useState<Tab>(getInitialDashboardTab);
  const [verified, setVerified] = useState(false);

  const utils = trpc.useUtils();
  const { data: verifyData, isLoading: verifying, isError: verificationError } =
    trpc.adminAuth.verify.useQuery(undefined, { enabled: !authLoading, retry: false, refetchOnWindowFocus: true });
  const requestCount = trpc.archive.copyRequestCount.useQuery(undefined, {
    enabled: verified && !authLoading && !verifying && (isSsoAdmin || !!verifyData?.valid),
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
    retry: false,
  });
  const pendingRequests = requestCount.data?.pending;

  useEffect(() => {
    if (authLoading || verifying) return;
    if (isSsoAdmin || verifyData?.valid) {
      setVerified(true);
    } else if (verifyData || verificationError) {
      setVerified(false);
      navigate("/admin");
    }
  }, [verifyData, verificationError, verifying, navigate, isSsoAdmin, authLoading]);

  const logoutMutation = trpc.adminAuth.logout.useMutation({
    onError: () => toast.error("Could not sign out. Please try again."),
  });
  const handleLogout = async () => {
    try {
      if (verifyData?.valid) await logoutMutation.mutateAsync();
      if (isSsoAdmin) await logoutWebsite();
      utils.adminAuth.verify.setData(undefined, { valid: false, username: null });
      setVerified(false);
      // Clear all in-memory admin query data, including contact and user records.
      window.location.assign("/admin");
    } catch {
      toast.error("Could not sign out. Please try again.");
    }
  };

  if (authLoading || verifying || !verified) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="glass rounded-2xl p-8 text-center">
          <Shield className="w-8 h-8 text-primary mx-auto mb-3 animate-pulse" />
          <p className="text-sm text-muted-foreground">
            Verifying admin session...
          </p>
        </div>
      </div>
    );
  }

  const navigation = [
    { label: "Community", items: [
      { id: "users", label: "Users", icon: Users },
      { id: "messages", label: "Messages", icon: Mail },
      { id: "archive-requests", label: "Archive requests", icon: Copy },
      { id: "articles", label: "Community articles", icon: PenLine },
    ] },
    { label: "Publishing", items: [
      { id: "news", label: "News", icon: FileText },
      { id: "pages", label: "Pages", icon: FileText },
    ] },
    { label: "Operations", items: [
      { id: "shop", label: "Shop", icon: ShoppingBag },
      { id: "world", label: "World", icon: Globe2 },
      { id: "automation", label: "Automation", icon: Bot },
      { id: "settings", label: "Settings", icon: Settings },
      { id: "logs", label: "Activity logs", icon: Activity },
    ] },
  ] as const;
  const identity = isSsoAdmin
    ? user?.email || user?.name || "admin"
    : verifyData?.username || "admin";

  const selectTab = (tab: Tab) => {
    setActiveTab(tab);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", tab);
    window.history.replaceState(window.history.state, "", url);
    window.scrollTo(0, 0);
  };

  return (
    <div className="admin-dashboard">
      <header className="admin-topbar">
        <div className="admin-brand">
          <img src="https://rs.rtsg.org/whiteandredrtsg_c075c4b3.png" alt="RTSG" />
          <span className="admin-brand-divider" />
          <h1>Administration</h1>
        </div>
        <div className="admin-topbar-actions">
          <div className="admin-identity">
            <Shield size={16} aria-hidden="true" />
            <div><strong>Administrator</strong><span>{identity}</span></div>
          </div>
          <a href="/" className="admin-view-site" aria-label="View public site"><ExternalLink size={15} /> <span>View site</span></a>
          <Button variant="outline" onClick={handleLogout} className="admin-secondary" disabled={logoutMutation.isPending}>
            <LogOut size={16} /> <span>Sign out</span>
          </Button>
        </div>
      </header>

      <div className="admin-layout">
        <aside className="admin-sidebar">
          <nav aria-label="Administration sections">
            {navigation.map(group => (
              <div className="admin-nav-group" key={group.label}>
                <p>{group.label}</p>
                {group.items.map(({ id, label, icon: Icon }) => (
                  <button key={id} type="button" onClick={() => selectTab(id)}
                    aria-current={activeTab === id ? "page" : undefined}
                    className={activeTab === id ? "is-active" : ""}>
                    <Icon size={18} aria-hidden="true" /><span>{label}</span>
                    {id === "archive-requests" && !!pendingRequests && (
                      <span className="admin-request-badge" aria-label={`${pendingRequests} pending copy requests`}>{pendingRequests > 99 ? "99+" : pendingRequests}</span>
                    )}
                  </button>
                ))}
              </div>
            ))}
          </nav>
        </aside>
        <div className="admin-mobile-nav">
          <label htmlFor="admin-section">Dashboard section</label>
          <select id="admin-section" value={activeTab} onChange={e => selectTab(e.target.value as Tab)}>
            {navigation.map(group => <optgroup key={group.label} label={group.label}>
              {group.items.map(item => <option key={item.id} value={item.id}>{item.label}{item.id === "archive-requests" && !!pendingRequests ? ` (${pendingRequests})` : ""}</option>)}
            </optgroup>)}
          </select>
          {!!pendingRequests && activeTab !== "archive-requests" && (
            <button className="admin-mobile-request-alert" onClick={() => selectTab("archive-requests")}>
              {pendingRequests} pending archive {pendingRequests === 1 ? "request" : "requests"}
            </button>
          )}
        </div>
        <main className="admin-content" id="admin-main">
          {activeTab === "users" && <UsersPanel />}
          {activeTab === "pages" && <PagesPanel />}
          {activeTab === "messages" && <MessagesPanel />}
          {activeTab === "archive-requests" && <ArchiveRequests pending={pendingRequests} />}
          {activeTab === "articles" && <ArticlesPanel />}
          {activeTab === "news" && <NewsPanel />}
          {activeTab === "shop" && <ShopPanel />}
          {activeTab === "world" && <WorldPanel />}
          {activeTab === "automation" && <AutomationPanel />}
          {activeTab === "settings" && <SettingsPanel />}
          {activeTab === "logs" && <LogsPanel />}
        </main>
      </div>
    </div>
  );
}

function AdminStatus({ tone = "neutral", children }: { tone?: "neutral" | "red" | "amber" | "green"; children: React.ReactNode }) {
  return <span className={`admin-status admin-status--${tone}`}><span aria-hidden="true" />{children}</span>;
}

function AdminEmpty({ children }: { children: React.ReactNode }) {
  return <div className="admin-empty" role="status">{children}</div>;
}

function AdminSearch({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder: string }) {
  return <div className="admin-search"><Search size={17} aria-hidden="true" /><input type="search" aria-label={placeholder} placeholder={placeholder} value={value} onChange={event => onChange(event.target.value)} /></div>;
}

function adminDate(date: Date | string | number) {
  return new Date(date).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function formatLogMetadata(metadata: string | null) {
  if (!metadata) return "—";

  try {
    const parsed = JSON.parse(metadata) as Record<string, unknown>;
    const entries = Object.entries(parsed).filter(
      ([, value]) => value !== null && value !== undefined && value !== ""
    );
    if (entries.length === 0) return "—";
    return entries
      .map(
        ([key, value]) =>
          `${key}: ${typeof value === "object" ? JSON.stringify(value) : String(value)}`
      )
      .join(" • ");
  } catch {
    return metadata;
  }
}

function LogsPanel() {
  const { data: logs, isLoading } = trpc.adminLogs.list.useQuery({
    limit: 100,
  });

  return (
    <div className="animate-fade-in">
      <h2 className="text-xl font-bold text-foreground mb-4">Admin Logs</h2>
      <p className="text-sm text-muted-foreground mb-6">
        Recent admin sign-ins, lockouts, and dashboard actions.
      </p>

      <div className="glass rounded-2xl overflow-hidden">
        {isLoading ? (
          <div className="p-8 text-center">
            <div className="w-8 h-8 border-2 border-primary/30 border-t-primary rounded-full animate-spin mx-auto" />
          </div>
        ) : logs && logs.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-white/5">
                  <th className="text-left px-5 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    Time
                  </th>
                  <th className="text-left px-5 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    Actor
                  </th>
                  <th className="text-left px-5 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    Action
                  </th>
                  <th className="text-left px-5 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    Target
                  </th>
                  <th className="text-left px-5 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    IP
                  </th>
                  <th className="text-left px-5 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    Details
                  </th>
                </tr>
              </thead>
              <tbody>
                {logs.map(log => (
                  <tr
                    key={log.id}
                    className="border-b border-white/5 last:border-0 hover:bg-white/[0.02] transition-colors"
                  >
                    <td className="px-5 py-4 text-sm text-muted-foreground whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString()}
                    </td>
                    <td className="px-5 py-4">
                      <div className="text-sm font-medium text-foreground">
                        {log.actorUsername || "Unknown"}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {log.actorRole || log.actorType}
                      </div>
                    </td>
                    <td className="px-5 py-4 text-sm font-medium text-foreground whitespace-nowrap">
                      {log.action}
                    </td>
                    <td className="px-5 py-4 text-sm text-muted-foreground whitespace-nowrap">
                      {log.targetType
                        ? `${log.targetType}${log.targetId ? `:${log.targetId}` : ""}`
                        : "—"}
                    </td>
                    <td className="px-5 py-4 text-sm text-muted-foreground whitespace-nowrap">
                      {log.ipAddress || "—"}
                    </td>
                    <td className="px-5 py-4 text-xs text-muted-foreground min-w-[16rem]">
                      {formatLogMetadata(log.metadata)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-12 text-center">
            <Activity className="w-12 h-12 text-muted-foreground/30 mx-auto mb-4" />
            <p className="text-muted-foreground">No admin logs yet.</p>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Users Panel ────────────────────────────────────────────────────────────

function UsersPanel() {
  const { data: users, refetch, isLoading, isError } = trpc.users.list.useQuery();
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const updateRole = trpc.users.updateRole.useMutation({
    onSuccess: () => {
      refetch();
      toast.success("Role updated");
    },
    onError: err => toast.error(err.message),
  });
  const muteMutation = trpc.users.mute.useMutation({
    onSuccess: () => {
      refetch();
      toast.success("User muted");
    },
    onError: err => toast.error(err.message),
  });
  const unmuteMutation = trpc.users.unmute.useMutation({
    onSuccess: () => {
      refetch();
      toast.success("User unmuted");
    },
    onError: err => toast.error(err.message),
  });
  const deleteUserArticlesMutation =
    trpc.users.deleteArticlesByUser.useMutation({
      onSuccess: data => {
        refetch();
        toast.success(
          `Deleted ${data.deletedCount} article${data.deletedCount === 1 ? "" : "s"}`
        );
      },
      onError: err => toast.error(err.message),
    });
  const deleteUserCommentsMutation =
    trpc.users.deleteCommentsByUser.useMutation({
      onSuccess: data => {
        refetch();
        toast.success(
          `Deleted ${data.deletedCount} comment${data.deletedCount === 1 ? "" : "s"}`
        );
      },
      onError: err => toast.error(err.message),
    });

  const handleDeleteUserArticles = (
    userId: number,
    userName: string | null
  ) => {
    const label = userName || "this user";
    if (
      confirm(
        `Delete ALL articles from ${label}? This also deletes comments on those articles and cannot be undone.`
      )
    ) {
      deleteUserArticlesMutation.mutate({ userId });
    }
  };

  const handleDeleteUserComments = (
    userId: number,
    userName: string | null
  ) => {
    const label = userName || "this user";
    if (confirm(`Delete ALL comments from ${label}? This cannot be undone.`)) {
      deleteUserCommentsMutation.mutate({ userId });
    }
  };

  const accounts = users ?? [];
  const roles = { admin: "Administrator", moderator: "Moderator", user: "Member" } as const;
  const query = search.trim().toLowerCase();
  const visibleUsers = accounts.filter(u =>
    (!query || [u.name, u.email, String(u.id)].some(value => value?.toLowerCase().includes(query))) &&
    (roleFilter === "all" || u.role === roleFilter) &&
    (statusFilter === "all" || (statusFilter === "muted" ? u.isMuted : !u.isMuted))
  );
  const isBusy = updateRole.isPending || muteMutation.isPending || unmuteMutation.isPending ||
    deleteUserArticlesMutation.isPending || deleteUserCommentsMutation.isPending;

  return (
    <section className="admin-workspace" aria-labelledby="admin-users-title">
      <div className="admin-page-heading">
        <div><h2 id="admin-users-title">Users</h2><p>Manage account permissions and community moderation.</p></div>
      </div>
      {!isLoading && !isError && (
        <div className="admin-metrics" aria-label="Account overview">
          <div><strong>{accounts.length}</strong><span>Total accounts</span></div>
          <div><strong>{accounts.filter(u => u.role === "admin").length}</strong><span>Administrators</span></div>
          <div><strong>{accounts.filter(u => u.role === "moderator").length}</strong><span>Moderators</span></div>
          <div><strong>{accounts.filter(u => u.isMuted).length}</strong><span>Muted accounts</span></div>
        </div>
      )}
      <div className="admin-data-surface">
        <div className="admin-data-heading">
          <h3>Account directory</h3>
          {!isLoading && !isError && <span aria-live="polite">{visibleUsers.length} of {accounts.length} accounts</span>}
        </div>
        <div className="admin-filterbar">
          <AdminSearch value={search} onChange={setSearch} placeholder="Search name, email or ID" />
          <label>Role<select value={roleFilter} onChange={e => setRoleFilter(e.target.value)}>
            <option value="all">All roles</option>
            <option value="admin">Administrator</option>
            <option value="moderator">Moderator</option>
            <option value="user">Member</option>
          </select></label>
          <label>Status<select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
            <option value="all">All statuses</option><option value="active">Not muted</option><option value="muted">Muted</option>
          </select></label>
        </div>
        {isLoading ? <AdminEmpty>Loading accounts…</AdminEmpty> : isError ? <AdminEmpty>
          <p>Unable to load the account directory.</p><Button variant="outline" onClick={() => refetch()}>Try again</Button>
        </AdminEmpty> : visibleUsers.length === 0 ? <AdminEmpty>
          {accounts.length ? "No accounts match these filters." : "No accounts found."}
        </AdminEmpty> : (
          <table className="admin-table admin-users-table">
            <thead><tr><th scope="col">Account / email</th><th scope="col">Role</th><th scope="col">Moderation</th><th scope="col">Joined</th><th scope="col" className="admin-table-actions">Actions</th></tr></thead>
            <tbody>{visibleUsers.map(u => (
              <tr key={u.id}>
                <td data-label="Account" className="admin-account-cell">
                  <div className="admin-account-avatar" aria-hidden="true">{(u.name || u.email || "?").trim().slice(0, 1).toUpperCase()}</div>
                  <div className="min-w-0">
                    <strong>{u.name || "Unnamed account"}</strong>
                    <span className="admin-account-email">{u.email || "No email provided"}</span>
                    <span className="admin-account-id">ID {u.id}</span>
                  </div>
                </td>
                <td data-label="Role"><AdminStatus tone={u.role === "admin" ? "red" : u.role === "moderator" ? "amber" : "neutral"}>{roles[u.role]}</AdminStatus></td>
                <td data-label="Moderation"><AdminStatus tone={u.isMuted ? "amber" : "green"}>{u.isMuted ? "Muted" : "Not muted"}</AdminStatus></td>
                <td data-label="Joined" className="admin-date-cell">{adminDate(u.createdAt)}</td>
                <td data-label="Actions" className="admin-table-actions">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="outline" size="sm" className="admin-secondary" disabled={isBusy} aria-label={`Manage ${u.name || u.email || `account ${u.id}`}`}>Manage <ChevronDown size={15} /></Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="admin-action-menu">
                      <DropdownMenuLabel>Account role</DropdownMenuLabel>
                      {(["user", "moderator", "admin"] as const).map(role => role !== u.role && (
                        <DropdownMenuItem key={role} onSelect={() => {
                          if (confirm(`Change ${u.name || u.email || "this account"} to ${roles[role]}?`)) updateRole.mutate({ userId: u.id, role });
                        }}>{role === "admin" ? <Crown /> : role === "moderator" ? <UserCheck /> : <Users />} Set as {roles[role].toLowerCase()}</DropdownMenuItem>
                      ))}
                      <DropdownMenuSeparator />
                      <DropdownMenuLabel>Moderation</DropdownMenuLabel>
                      <DropdownMenuItem onSelect={() => u.isMuted ? unmuteMutation.mutate({ userId: u.id }) : muteMutation.mutate({ userId: u.id })}>
                        {u.isMuted ? <UserCheck /> : <UserX />} {u.isMuted ? "Unmute account" : "Mute account"}
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem variant="destructive" onSelect={() => handleDeleteUserComments(u.id, u.name)}><MessageSquare /> Delete all comments</DropdownMenuItem>
                      <DropdownMenuItem variant="destructive" onSelect={() => handleDeleteUserArticles(u.id, u.name)}><Trash2 /> Delete all articles</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
    </section>
  );
}

// ─── Pages Panel ────────────────────────────────────────────────────────────

function PagesPanel() {
  const { data: pages, refetch } = trpc.pages.list.useQuery();
  const utils = trpc.useUtils();
  const editorialPage = pages?.find(page => page.slug === ABOUT_EDITORIAL_SLUG);
  const visiblePages = [
    { slug: ABOUT_EDITORIAL_SLUG, title: editorialPage?.title ?? ABOUT_INTRO_TITLE, content: editorialPage?.content ?? ABOUT_INTRO_CONTENT },
    ...(pages ?? []).filter(page => page.slug !== "about" && page.slug !== ABOUT_EDITORIAL_SLUG),
  ];
  const [editingSlug, setEditingSlug] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editContent, setEditContent] = useState("");

  const updatePage = trpc.pages.update.useMutation({
    onSuccess: () => {
      refetch();
      utils.pages.getBySlug.invalidate();
      setEditingSlug(null);
      toast.success("Page updated");
    },
    onError: err => toast.error(err.message),
  });

  const startEdit = (slug: string, title: string, content: string) => {
    setEditingSlug(slug);
    setEditTitle(title);
    setEditContent(content);
  };

  return (
    <div className="animate-fade-in">
      <h2 className="text-xl font-bold text-foreground mb-4">Page Editor</h2>
      <p className="text-sm text-muted-foreground mb-6">
        Edit the About and Resources page content. Supports Markdown formatting.
      </p>

      {editingSlug ? (
        <div className="glass rounded-2xl p-6 animate-slide-up">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-semibold text-foreground">
              Editing: {editingSlug === ABOUT_EDITORIAL_SLUG ? "about" : editingSlug}
            </h3>
            <Button
              variant="ghost"
              onClick={() => setEditingSlug(null)}
              className="rounded-xl text-muted-foreground hover:text-foreground"
            >
              Cancel
            </Button>
          </div>
          <div className="space-y-4">
            <div>
              <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2 block">
                Title
              </label>
              <input
                type="text"
                value={editTitle}
                onChange={e => setEditTitle(e.target.value)}
                className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-foreground focus:outline-none focus:border-primary/50 focus:ring-1 focus:ring-primary/30 transition-all"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2 block">
                Content (Markdown)
              </label>
              <textarea
                value={editContent}
                onChange={e => setEditContent(e.target.value)}
                rows={12}
                className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-foreground font-mono text-sm focus:outline-none focus:border-primary/50 focus:ring-1 focus:ring-primary/30 transition-all resize-none"
              />
            </div>
            <div className="flex justify-end">
              <Button
                onClick={() =>
                  updatePage.mutate({
                    slug: editingSlug,
                    title: editTitle,
                    content: editContent,
                  })
                }
                disabled={updatePage.isPending}
                className="rounded-xl gap-2 bg-primary hover:bg-primary/90 text-primary-foreground transition-transform duration-150 active:scale-[0.97]"
              >
                <Save className="w-4 h-4" />
                {updatePage.isPending ? "Saving..." : "Save Changes"}
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {visiblePages.map(page => (
            <div
              key={page.slug}
              className="glass glass-hover rounded-2xl p-5 flex items-center justify-between"
            >
              <div>
                <h3 className="font-semibold text-foreground">{page.title}</h3>
                <p className="text-sm text-muted-foreground">/{page.slug === ABOUT_EDITORIAL_SLUG ? "about" : page.slug}</p>
              </div>
              <Button
                onClick={() =>
                  startEdit(page.slug, page.title, page.content || "")
                }
                className="rounded-xl gap-2 bg-white/5 hover:bg-white/10 text-foreground border border-white/10"
              >
                <FileText className="w-4 h-4" />
                Edit
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Messages Panel ─────────────────────────────────────────────────────────

function MessagesPanel() {
  const { data: messages, refetch } = trpc.contact.list.useQuery();
  const markRead = trpc.contact.markRead.useMutation({
    onSuccess: () => refetch(),
  });
  const deleteMsg = trpc.contact.delete.useMutation({
    onSuccess: () => {
      refetch();
      toast.success("Message deleted");
    },
    onError: err => toast.error(err.message),
  });

  return (
    <div className="animate-fade-in">
      <h2 className="text-xl font-bold text-foreground mb-4">
        Contact Messages
      </h2>
      <p className="text-sm text-muted-foreground mb-6">
        Messages submitted through the contact form.
      </p>

      <div className="space-y-3">
        {messages && messages.length > 0 ? (
          messages.map(msg => (
            <div
              key={msg.id}
              className={`glass rounded-2xl p-5 ${!msg.isRead ? "border-l-2 border-l-primary" : ""}`}
            >
              <div className="flex items-start justify-between mb-3">
                <div>
                  <h3 className="font-semibold text-foreground">
                    {msg.subject}
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    From: {msg.name} ({msg.email}) •{" "}
                    {new Date(msg.createdAt).toLocaleString()}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  {!msg.isRead && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => markRead.mutate({ id: msg.id })}
                      className="rounded-lg text-xs text-primary hover:bg-primary/10 h-7 px-2"
                      title="Mark as read"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      if (confirm("Delete this message?"))
                        deleteMsg.mutate({ id: msg.id });
                    }}
                    className="rounded-lg text-xs text-destructive hover:bg-destructive/10 h-7 px-2"
                    title="Delete"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </div>
              <p className="text-sm text-foreground/80 whitespace-pre-wrap">
                {msg.message}
              </p>
            </div>
          ))
        ) : (
          <div className="glass rounded-2xl p-12 text-center">
            <Mail className="w-12 h-12 text-muted-foreground/30 mx-auto mb-4" />
            <p className="text-muted-foreground">No messages yet.</p>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Articles Moderation Panel ──────────────────────────────────────────────

function ArticlesPanel() {
  const { data: articlesList, refetch } = trpc.articles.list.useQuery();

  const deleteArticle = trpc.articles.delete.useMutation({
    onSuccess: () => {
      refetch();
      toast.success("Article deleted");
    },
    onError: (err: any) => toast.error(err.message),
  });

  const togglePin = trpc.articles.togglePin.useMutation({
    onSuccess: () => {
      refetch();
      toast.success("Article updated");
    },
    onError: (err: any) => toast.error(err.message),
  });

  const toggleLock = trpc.articles.toggleLock.useMutation({
    onSuccess: () => {
      refetch();
      toast.success("Article updated");
    },
    onError: (err: any) => toast.error(err.message),
  });

  return (
    <div className="animate-fade-in">
      <h2 className="text-xl font-bold text-foreground mb-4">
        Article Moderation
      </h2>
      <p className="text-sm text-muted-foreground mb-6">
        Pin, lock, or delete community-submitted articles. Locked articles
        prevent new comments.
      </p>

      <div className="space-y-2">
        {articlesList && articlesList.length > 0 ? (
          articlesList.map((article: any) => (
            <div
              key={article.id}
              className="glass rounded-2xl p-5 flex items-center justify-between"
            >
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-1">
                  {article.isPinned && (
                    <Pin className="w-3.5 h-3.5 text-primary shrink-0" />
                  )}
                  {article.isLocked && (
                    <Lock className="w-3.5 h-3.5 text-yellow-400 shrink-0" />
                  )}
                  <h3 className="font-semibold text-foreground truncate">
                    {article.title}
                  </h3>
                </div>
                <p className="text-xs text-muted-foreground">
                  by {article.authorName || "Anonymous"} •{" "}
                  {new Date(article.createdAt).toLocaleDateString()} •{" "}
                  <Eye className="w-3 h-3 inline" /> {article.viewCount} •{" "}
                  {article.commentCount} comments
                </p>
              </div>
              <div className="flex items-center gap-1 shrink-0 ml-4">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    togglePin.mutate({
                      id: article.id,
                      isPinned: !article.isPinned,
                    })
                  }
                  className={`rounded-lg h-8 w-8 p-0 ${article.isPinned ? "text-primary" : "text-muted-foreground hover:text-foreground"}`}
                  title={article.isPinned ? "Unpin" : "Pin"}
                >
                  <Pin className="w-4 h-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    toggleLock.mutate({
                      id: article.id,
                      isLocked: !article.isLocked,
                    })
                  }
                  className={`rounded-lg h-8 w-8 p-0 ${article.isLocked ? "text-yellow-400" : "text-muted-foreground hover:text-foreground"}`}
                  title={article.isLocked ? "Unlock" : "Lock"}
                >
                  {article.isLocked ? (
                    <Unlock className="w-4 h-4" />
                  ) : (
                    <Lock className="w-4 h-4" />
                  )}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    if (confirm(`Delete article "${article.title}"?`))
                      deleteArticle.mutate({ id: article.id });
                  }}
                  className="rounded-lg h-8 w-8 p-0 text-destructive hover:bg-destructive/10"
                  title="Delete article"
                >
                  <Trash2 className="w-4 h-4" />
                </Button>
              </div>
            </div>
          ))
        ) : (
          <div className="glass rounded-2xl p-12 text-center">
            <Gavel className="w-12 h-12 text-muted-foreground/30 mx-auto mb-4" />
            <p className="text-muted-foreground">No articles to moderate.</p>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── News Panel ─────────────────────────────────────────────────────────────

function isRichTextEmpty(html: string) {
  const text = html
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .trim();
  const hasMedia = /<(img|iframe|video|audio)\b/i.test(html);
  return !text && !hasMedia;
}

function normalizeTag(value: string) {
  return value.trim().replace(/\s+/g, " ").slice(0, 48);
}

const NEWS_PREVIEW_STORAGE_PREFIX = "rtsg-news-preview:";

function isNewsSubdomainHost() {
  if (typeof window === "undefined") return false;
  return window.location.hostname === "news.rtsg.org";
}

function normalizeAuthorXUrl(value: string) {
  const trimmedValue = value.trim();
  if (!trimmedValue) return "";

  const handle = trimmedValue.match(/^@?([A-Za-z0-9_]{1,15})$/)?.[1];
  if (handle) return `https://x.com/${handle}`;

  try {
    const url = new URL(
      /^[a-z]+:\/\//i.test(trimmedValue)
        ? trimmedValue
        : `https://${trimmedValue}`
    );
    const hostname = url.hostname.replace(/^www\./, "").toLowerCase();
    if (hostname !== "x.com" && hostname !== "twitter.com") return "";
    url.protocol = "https:";
    return url.toString();
  } catch {
    return "";
  }
}

function NewsPanel() {
  const newsUtils = trpc.useUtils();
  const [newsPage, setNewsPage] = useState(0);
  const { data: newsArticles, isLoading: newsLoading, isError: newsError, refetch: refetchNews } = trpc.news.adminList.useQuery({
    limit: 100, offset: newsPage * 100,
  }, { refetchInterval: 60000 });
  const {
    data: featureOptions,
    isLoading: featureOptionsLoading,
    isError: featureOptionsError,
  } = trpc.news.featureOptions.useQuery();
  const [featuredChoice, setFeaturedChoice] = useState<string | null>(null);
  const currentFeaturedChoice = featureOptions?.find(article => article.isFeatured)?.id.toString() ?? "";
  const selectedFeaturedChoice = featuredChoice ?? currentFeaturedChoice;
  const [breakingChoice, setBreakingChoice] = useState<string | null>(null);
  const currentBreakingChoice = featureOptions?.find(article => article.isBreaking)?.id.toString() ?? "";
  const selectedBreakingChoice = breakingChoice ?? currentBreakingChoice;
  const refreshNews = () => Promise.all([
    newsUtils.news.list.invalidate(),
    newsUtils.news.adminList.invalidate(),
    newsUtils.news.getFeatured.invalidate(),
    newsUtils.news.getBreaking.invalidate(),
    newsUtils.news.featureOptions.invalidate(),
  ]);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [title, setTitle] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [category, setCategory] = useState<NewsCategory>(DEFAULT_NEWS_CATEGORY);
  const [excerpt, setExcerpt] = useState("");
  const [coverImageUrl, setCoverImageUrl] = useState("");
  const [content, setContent] = useState("");
  const [attributions, setAttributions] = useState("");
  const [authorName, setAuthorName] = useState("");
  const [authorXUrl, setAuthorXUrl] = useState("");
  const [makeFeatured, setMakeFeatured] = useState(false);
  const [makeBreaking, setMakeBreaking] = useState(false);
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState("");
  const [successArticleUrl, setSuccessArticleUrl] = useState("");
  const [editorOpen, setEditorOpen] = useState(false);
  const [wasPublished, setWasPublished] = useState(false);
  const [newsSearch, setNewsSearch] = useState("");
  const [newsFilter, setNewsFilter] = useState<"all" | "draft" | "published">("all");
  const initialSnapshot = useRef<string | null>(null);
  const formSnapshot = JSON.stringify([title, subtitle, category, excerpt, coverImageUrl,
    isRichTextEmpty(content) ? "" : content, attributions, authorName, authorXUrl, makeFeatured, makeBreaking, tags]);
  const emptySnapshot = JSON.stringify(["", "", DEFAULT_NEWS_CATEGORY, "", "", "", "", "", "", false, false, []]);
  const hasChanges = formSnapshot !== (initialSnapshot.current ?? emptySnapshot) || !!tagInput.trim();
  const coverInputRef = useRef<HTMLInputElement>(null);

  const resetForm = () => {
    initialSnapshot.current = null;
    setWasPublished(false);
    setEditingId(null);
    setTitle("");
    setSubtitle("");
    setCategory(DEFAULT_NEWS_CATEGORY);
    setExcerpt("");
    setCoverImageUrl("");
    setContent("");
    setAttributions("");
    setAuthorName("");
    setAuthorXUrl("");
    setMakeFeatured(false);
    setMakeBreaking(false);
    setTags([]);
    setTagInput("");
  };

  const uploadImage = trpc.upload.image.useMutation();
  const createNews = trpc.news.create.useMutation();
  const updateNews = trpc.news.update.useMutation();
  const setFeatured = trpc.news.setFeatured.useMutation();
  const setBreaking = trpc.news.setBreaking.useMutation();

  const featureNews = trpc.news.setFeatured.useMutation({
    onSuccess: async (_result, input) => {
      await refreshNews();
      setFeaturedChoice(null);
      toast.success(input.id === null ? "Featured article is now automatic" : "Featured article updated");
    },
    onError: (err: any) => toast.error(err.message),
  });

  const breakingNews = trpc.news.setBreaking.useMutation({
    onSuccess: async (_result, input) => {
      await refreshNews();
      setBreakingChoice(null);
      toast.success(input.id === null ? "Breaking article is now automatic" : "Breaking article updated");
    },
    onError: err => toast.error(err.message),
  });

  const deleteNews = trpc.news.delete.useMutation({
    onSuccess: async () => {
      await refreshNews();
      setFeaturedChoice(null);
      setBreakingChoice(null);
      toast.success("News article deleted");
    },
    onError: (err: any) => toast.error(err.message),
  });

  type NewsArticle = NonNullable<typeof newsArticles>[number];
  const startEdit = (article: NewsArticle) => {
    const articleCategory = (article.category || DEFAULT_NEWS_CATEGORY) as NewsCategory;
    const articleTags = Array.isArray(article.tags) ? article.tags : [];
    const featured = Boolean(article.isFeatured);
    const breaking = Boolean(article.isBreaking);
    initialSnapshot.current = JSON.stringify([
      article.title, article.subtitle || "", articleCategory, article.excerpt || "",
      article.coverImageUrl || "", isRichTextEmpty(article.content || "") ? "" : article.content,
      article.attributions || "", article.authorName || "", article.authorXUrl || "", featured, breaking, articleTags,
    ]);
    setEditingId(article.id);
    setTitle(article.title);
    setSubtitle(article.subtitle || "");
    setCategory(articleCategory);
    setExcerpt(article.excerpt || "");
    setCoverImageUrl(article.coverImageUrl || "");
    setContent(article.content || "");
    setAttributions(article.attributions || "");
    setAuthorName(article.authorName || "");
    setAuthorXUrl(article.authorXUrl || "");
    setMakeFeatured(featured);
    setMakeBreaking(breaking);
    setTags(articleTags);
    setTagInput("");
    setWasPublished(article.status === "published" && article.isPublished);
    setEditorOpen(true);
    window.scrollTo(0, 0);
  };

  const openNewArticle = () => {
    resetForm();
    setEditorOpen(true);
    window.scrollTo(0, 0);
  };

  const closeEditor = () => {
    if (hasChanges && !confirm("Discard unsaved changes to this article?")) return;
    resetForm();
    setEditorOpen(false);
    window.scrollTo(0, 0);
  };

  const addTag = (value: string) => {
    const nextTag = normalizeTag(value);
    if (!nextTag) return;
    setTags(currentTags =>
      Array.from(new Set([...currentTags, nextTag])).slice(0, 12)
    );
    setTagInput("");
  };

  const handleTagKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      addTag(tagInput);
    }
    if (event.key === "Backspace" && !tagInput && tags.length > 0) {
      setTags(currentTags => currentTags.slice(0, -1));
    }
  };

  const handleCoverUpload = async (file: File) => {
    if (!file.type.startsWith("image/")) {
      toast.error("Please upload an image file");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Image must be under 5MB");
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      const base64 = (reader.result as string).split(",")[1];
      try {
        const result = await uploadImage.mutateAsync({
          imageBase64: base64,
          mimeType: file.type,
          filename: file.name,
          folder: "news",
        });
        setCoverImageUrl(result.url);
        toast.success("Cover image uploaded");
      } catch (error: any) {
        toast.error(error?.message || "Failed to upload cover image");
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async (status: "draft" | "published") => {
    const payload = {
      title: title.trim(),
      subtitle: subtitle.trim() || undefined,
      category,
      excerpt: excerpt.trim() || undefined,
      coverImageUrl: coverImageUrl.trim() || undefined,
      content,
      attributions: attributions.trim() || undefined,
      authorName: authorName.trim() || undefined,
      authorXUrl: authorXUrl.trim() || undefined,
      tags,
      status,
      isPublished: status === "published",
    };

    if (!payload.title) {
      toast.error("Title is required");
      return;
    }
    if (
      status === "published" &&
      (!payload.subtitle || isRichTextEmpty(content))
    ) {
      toast.error("Subtitle and body are required before publishing");
      return;
    }

    if (status === "draft" && wasPublished && !confirm("Move this published article back to draft? It will no longer be publicly available.")) return;

    try {
      const result = editingId
        ? await updateNews.mutateAsync({ id: editingId, ...payload })
        : await createNews.mutateAsync({
            ...payload,
            isFeatured: makeFeatured && status === "published",
            isBreaking: makeBreaking && status === "published",
          });

      if (editingId && makeFeatured && status === "published") {
        await setFeatured.mutateAsync({ id: result.articleId });
      } else if (editingId && !makeFeatured && status === "published" &&
          currentFeaturedChoice === String(editingId)) {
        await setFeatured.mutateAsync({ id: null });
      }

      if (editingId && status === "published") {
        if (makeBreaking) {
          await setBreaking.mutateAsync({ id: result.articleId });
        } else if (currentBreakingChoice === String(editingId)) {
          await setBreaking.mutateAsync({ id: null });
        }
      }

      await refreshNews();
      setFeaturedChoice(null);
      setBreakingChoice(null);
      resetForm();
      setEditorOpen(false);
      window.scrollTo(0, 0);

      if (status === "published") {
        setSuccessArticleUrl(result.articleUrl);
      } else {
        toast.success("News draft saved");
      }
    } catch (error: any) {
      toast.error(error?.message || "Failed to save news article");
    }
  };

  const openPreview = () => {
    const previewId =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${Date.now()}`;
    const previewPath = isNewsSubdomainHost()
      ? `/preview?id=${encodeURIComponent(previewId)}`
      : `/news/preview?id=${encodeURIComponent(previewId)}`;
    const previewArticle = {
      title: title.trim() || "Untitled News Article",
      subtitle: subtitle.trim() || null,
      category,
      excerpt: excerpt.trim() || null,
      coverImageUrl: coverImageUrl.trim() || null,
      content: isRichTextEmpty(content) ? "<p></p>" : content,
      attributions: attributions.trim() || null,
      authorName: authorName.trim() || "RTSG",
      authorXUrl: normalizeAuthorXUrl(authorXUrl),
      tags,
      createdAt: new Date().toISOString(),
      viewCount: 0,
    };

    window.localStorage.setItem(
      `${NEWS_PREVIEW_STORAGE_PREFIX}${previewId}`,
      JSON.stringify(previewArticle)
    );
    window.open(`${window.location.origin}${previewPath}`, "_blank");
  };

  const copySuccessLink = async () => {
    try {
      await navigator.clipboard.writeText(successArticleUrl);
      toast.success("Link copied");
    } catch {
      toast.error("Could not copy link");
    }
  };

  const isSaving = createNews.isPending || updateNews.isPending || setFeatured.isPending || setBreaking.isPending;
  const editorBusy = isSaving || uploadImage.isPending;
  const articles = newsArticles ?? [];
  const isPublished = (article: NewsArticle) => article.status === "published" && article.isPublished;
  const draftCount = articles.filter(article => !isPublished(article)).length;
  const publishedCount = articles.length - draftCount;
  const query = newsSearch.trim().toLowerCase();
  const visibleArticles = articles.filter(article =>
    (newsFilter === "all" || (newsFilter === "published" ? isPublished(article) : !isPublished(article))) &&
    (!query || [article.title, article.subtitle, article.category, article.authorName, ...(article.tags ?? [])].some(value => value?.toLowerCase().includes(query)))
  );

  return (
    <section className="admin-workspace" aria-labelledby="admin-news-title">
      {!editorOpen ? <>
        <div className="admin-page-heading">
          <div><h2 id="admin-news-title">News</h2><p>Write and manage articles published on RTSG News.</p></div>
          <Button onClick={openNewArticle} className="admin-primary"><Plus size={18} /> New article</Button>
        </div>
        <section className="admin-home-placements" aria-labelledby="news-placements-heading">
          <div className="admin-placements-heading"><h3 id="news-placements-heading">Homepage placements</h3><p>Choose the hero's Breaking story and the separate Featured story below it. Automatic mode uses recent published stories.</p></div>
          <div className="admin-feature-strip admin-breaking-strip">
            <div className="admin-feature-description">
              <span className="admin-breaking-icon" aria-hidden="true"><Activity size={20} /></span><div>
                <h3>Breaking</h3>
                <p>Hero box beside Primus Inter Pares.</p>
              </div>
            </div>
            <div className="admin-feature-controls">
              <label className="sr-only" htmlFor="news-breaking-select">Breaking article on the News hero</label>
              <select id="news-breaking-select" value={selectedBreakingChoice} disabled={featureOptionsLoading || featureOptionsError || breakingNews.isPending}
                onChange={event => setBreakingChoice(event.target.value)}>
                <option value="">Automatic — latest available article</option>
                {featureOptions?.map(article => <option key={article.id} value={String(article.id)}>{article.title}</option>)}
              </select>
              <Button variant="outline" className="admin-secondary" disabled={featureOptionsLoading || featureOptionsError || breakingNews.isPending ||
                selectedBreakingChoice === currentBreakingChoice || (!!selectedBreakingChoice && !featureOptions?.some(article => String(article.id) === selectedBreakingChoice))}
                onClick={() => breakingNews.mutate({ id: selectedBreakingChoice ? Number(selectedBreakingChoice) : null })}>
                <Check size={16} /> {breakingNews.isPending ? "Saving…" : "Save breaking"}
              </Button>
            </div>
          </div>
          <div className="admin-feature-strip">
            <div className="admin-feature-description">
              <Star size={20} aria-hidden="true" /><div>
                <h3>Featured</h3>
                <p>Main featured story below the hero.</p>
              </div>
            </div>
            <div className="admin-feature-controls">
              <label className="sr-only" htmlFor="news-featured-select">Featured article below the News hero</label>
              <select id="news-featured-select" value={selectedFeaturedChoice} disabled={featureOptionsLoading || featureOptionsError || featureNews.isPending}
                onChange={event => setFeaturedChoice(event.target.value)}>
                <option value="">Automatic — latest available article</option>
                {featureOptions?.map(article => <option key={article.id} value={String(article.id)}>{article.title}</option>)}
              </select>
              <Button variant="outline" className="admin-secondary" disabled={featureOptionsLoading || featureOptionsError || featureNews.isPending ||
                selectedFeaturedChoice === currentFeaturedChoice || (!!selectedFeaturedChoice && !featureOptions?.some(article => String(article.id) === selectedFeaturedChoice))}
                onClick={() => featureNews.mutate({ id: selectedFeaturedChoice ? Number(selectedFeaturedChoice) : null })}>
                <Check size={16} /> {featureNews.isPending ? "Saving…" : "Save featured"}
              </Button>
            </div>
          </div>
          {featureOptionsLoading && <p role="status" className="admin-feature-feedback">Loading published articles…</p>}
          {featureOptionsError && <p role="alert" className="admin-feature-feedback text-destructive">Unable to load article placement options.</p>}
        </section>
        <div className="admin-data-surface">
          <div className="admin-data-heading"><h3>Article directory</h3><span aria-live="polite">{!newsLoading && !newsError ? `${visibleArticles.length} of ${articles.length} loaded articles` : ""}</span></div>
          <div className="admin-filterbar admin-news-filterbar">
            <div className="admin-list-tabs" role="group" aria-label="Filter articles by status">
              {([{ id: "all", label: "All", count: articles.length }, { id: "draft", label: "Drafts", count: draftCount }, { id: "published", label: "Published", count: publishedCount }] as const).map(filter => (
                <button key={filter.id} type="button" aria-pressed={newsFilter === filter.id} onClick={() => setNewsFilter(filter.id)}>{filter.label}<span>{filter.count}</span></button>
              ))}
            </div>
            <AdminSearch value={newsSearch} onChange={setNewsSearch} placeholder="Search articles, authors or tags" />
          </div>
          {newsLoading ? <AdminEmpty>Loading articles…</AdminEmpty> : newsError ? <AdminEmpty><p>Unable to load news articles.</p><Button variant="outline" onClick={() => refetchNews()}>Try again</Button></AdminEmpty> : visibleArticles.length === 0 ? <AdminEmpty>{articles.length ? "No articles match these filters on this page." : newsPage > 0 ? "No more articles." : "No news articles yet. Select New article to get started."}</AdminEmpty> : (
            <table className="admin-table admin-news-table">
              <thead><tr><th scope="col">Headline / author</th><th scope="col">Category</th><th scope="col">Status</th><th scope="col">Created</th><th scope="col" title="Recorded article opens, not unique visitors">Views</th><th scope="col" className="admin-table-actions">Actions</th></tr></thead>
              <tbody>{visibleArticles.map(article => {
                const published = isPublished(article);
                return <tr key={article.id}>
                  <td data-label="Article"><div className="admin-article-title">
                    {article.coverImageUrl && <img src={article.coverImageUrl} alt="" loading="lazy" />}
                    <div className="min-w-0">
                      <button type="button" className="admin-headline-link" onClick={() => startEdit(article)}>{article.title}</button>
                      <span className="admin-article-author">{article.authorName || "RTSG"}</span>
                      <div className="admin-placement-labels">
                        {article.isBreaking && published && <span className="admin-featured-label"><Activity size={13} /> Breaking</span>}
                        {article.isFeatured && published && <span className="admin-featured-label"><Star size={13} /> Featured</span>}
                      </div>
                    </div>
                  </div></td>
                  <td data-label="Category">{article.category || "—"}</td>
                  <td data-label="Status"><AdminStatus tone={published ? "green" : "amber"}>{published ? "Published" : "Draft"}</AdminStatus></td>
                  <td data-label="Created" className="admin-date-cell">{adminDate(article.createdAt)}</td>
                  <td data-label="Views" className="admin-news-views"><strong>{article.viewCount.toLocaleString()}</strong>{article.commentCount != null && <small>{article.commentCount.toLocaleString()} {article.commentCount === 1 ? "comment" : "comments"}</small>}</td>
                  <td data-label="Actions" className="admin-table-actions">
                    <div className="admin-row-actions">
                      <Button variant="outline" size="sm" className="admin-secondary" onClick={() => startEdit(article)}><PenLine size={15} /> Edit</Button>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild><Button variant="ghost" size="sm" aria-label={`More actions for ${article.title}`} disabled={featureNews.isPending || breakingNews.isPending || deleteNews.isPending}>More <ChevronDown size={14} /></Button></DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="admin-action-menu">
                          {published && <DropdownMenuItem asChild><a href={createNewsArticlePath(article, { subdomain: isNewsSubdomainHost() }) + "#news-comments"} target="_blank" rel="noopener noreferrer"><MessageSquare /> View discussion</a></DropdownMenuItem>}
                          <DropdownMenuItem disabled={!published || Boolean(article.isFeatured)} onSelect={() => featureNews.mutate({ id: article.id })}><Star /> Set as featured</DropdownMenuItem>
                          <DropdownMenuItem disabled={!published || Boolean(article.isBreaking)} onSelect={() => breakingNews.mutate({ id: article.id })}><Activity /> Set as breaking</DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem variant="destructive" onSelect={() => { if (confirm(`Delete news article "${article.title}"?`)) deleteNews.mutate({ id: article.id }); }}><Trash2 /> Delete article</DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </td>
                </tr>;
              })}</tbody>
            </table>
          )}
          {(newsPage > 0 || articles.length === 100) && <div className="admin-news-pagination">
            <Button variant="outline" disabled={newsPage === 0 || newsLoading} onClick={() => setNewsPage(page => page - 1)}>Previous</Button>
            <span>Page {newsPage + 1}</span>
            <Button variant="outline" disabled={articles.length < 100 || newsLoading} onClick={() => setNewsPage(page => page + 1)}>Next</Button>
          </div>}
        </div>
      </> : <>
        <div className="admin-editor-heading">
          <Button variant="ghost" className="admin-back" onClick={closeEditor} disabled={editorBusy}><ArrowLeft size={17} /> Back to articles</Button>
          <div className="admin-page-heading"><div><h2 id="admin-news-title">{editingId ? "Edit article" : "New article"}</h2><p>{editingId ? "Edit the story and its publishing details." : "Create a story for RTSG News."}</p></div>
            <AdminStatus tone={wasPublished ? "green" : "amber"}>{wasPublished ? "Published" : editingId ? "Draft" : "Unsaved draft"}</AdminStatus>
          </div>
        </div>
        <div className="admin-editor-actions">
          <div className="admin-editor-state" role="status">{isSaving ? "Saving changes…" : uploadImage.isPending ? "Uploading cover…" : hasChanges ? "Unsaved changes" : "Ready to edit"}</div>
          <div className="admin-editor-buttons">
            <Button variant="outline" className="admin-secondary" onClick={openPreview}><Eye size={17} /> Preview</Button>
            <Button variant="outline" className="admin-secondary" onClick={() => handleSave("draft")} disabled={editorBusy}><Save size={17} /> {wasPublished ? "Move to draft" : "Save draft"}</Button>
            <Button className="admin-primary" onClick={() => handleSave("published")} disabled={editorBusy}><Check size={17} /> {isSaving ? "Saving…" : wasPublished ? "Publish update" : "Publish article"}</Button>
          </div>
        </div>
        <div className="admin-editor-layout">
          <div className="admin-writing">
            <section className="admin-form-section">
              <h3>Story</h3>
              <div className="admin-field">
                <label htmlFor="news-title">Headline <span>Required</span></label>
                <input id="news-title" className="admin-headline-input" value={title} onChange={e => setTitle(e.target.value)} placeholder="Enter the news headline" required />
              </div>
              <div className="admin-field">
                <label htmlFor="news-subtitle">Subtitle <span>Required to publish</span></label>
                <input id="news-subtitle" value={subtitle} onChange={e => setSubtitle(e.target.value)} placeholder="Short introduction below the headline" />
              </div>
              <div className="admin-field">
                <h4 id="news-body-label">Article body <span>Required to publish</span></h4>
                <div role="group" aria-labelledby="news-body-label"><RichTextEditor content={content} onChange={setContent} placeholder="Write the news article here…" size="large" imageUploadFolder="news" /></div>
              </div>
              <div className="admin-field">
                <label htmlFor="news-attributions">Credits and attributions <span>Optional</span></label>
                <textarea id="news-attributions" value={attributions} onChange={e => setAttributions(e.target.value)} rows={4} placeholder="Photo credits, contributors, sources, corrections, or other notes" />
              </div>
            </section>
          </div>
          <aside className="admin-publishing" aria-label="Publishing details">
            <section className="admin-form-section">
              <h3>Publishing details</h3>
              <div className="admin-field"><label htmlFor="news-category">Category</label>
                <select id="news-category" value={category} onChange={e => setCategory(e.target.value as NewsCategory)}>
                  {NEWS_CATEGORIES.map(option => <option key={option} value={option}>{option === "Editorials" ? "Editorial" : option}</option>)}
                </select>
              </div>
              <div className="admin-field">
                <h4>Cover image</h4>
                <input ref={coverInputRef} type="file" accept="image/*" className="hidden" onChange={e => { const file = e.target.files?.[0]; if (file) handleCoverUpload(file); e.target.value = ""; }} />
                {coverImageUrl && <div className="admin-cover-preview"><img src={coverImageUrl} alt="Article cover" /><Button variant="ghost" size="sm" onClick={() => setCoverImageUrl("")} disabled={editorBusy}>Remove image</Button></div>}
                <Button variant="outline" className="admin-secondary w-full" onClick={() => coverInputRef.current?.click()} disabled={editorBusy}><ImageIcon size={17} /> {uploadImage.isPending ? "Uploading…" : coverImageUrl ? "Replace image" : "Upload cover image"}</Button>
                <p>Image files up to 5 MB.</p>
              </div>
              <div className="admin-field">
                <label htmlFor="news-excerpt">Summary <span>Optional</span></label>
                <textarea id="news-excerpt" value={excerpt} onChange={e => setExcerpt(e.target.value)} rows={3} placeholder="A brief description of the article" />
              </div>
              <div className="admin-field">
                <label htmlFor="news-tags">Tags <span>{tags.length}/12</span></label>
                <div className="admin-tags">
                  {tags.map(tag => <button type="button" key={tag} onClick={() => setTags(current => current.filter(item => item !== tag))} aria-label={`Remove tag ${tag}`}>{tag} <X size={13} /></button>)}
                  <input id="news-tags" value={tagInput} onChange={e => setTagInput(e.target.value)} onKeyDown={handleTagKeyDown} onBlur={() => addTag(tagInput)} placeholder="Add a tag" />
                </div>
                <p>Press Enter or comma to add each tag.</p>
              </div>
            </section>
            <section className="admin-form-section">
              <h3>Byline</h3>
              <div className="admin-field"><label htmlFor="news-author">Author / contributor</label><input id="news-author" value={authorName} onChange={e => setAuthorName(e.target.value)} placeholder="RTSG" /></div>
              <div className="admin-field"><label htmlFor="news-author-x">X profile <span>Optional</span></label><input id="news-author-x" value={authorXUrl} onChange={e => setAuthorXUrl(e.target.value)} placeholder="@rtsg or https://x.com/rtsg" /></div>
            </section>
            <section className="admin-form-section">
              <h3>News homepage</h3>
              <label className="admin-checkbox"><input type="checkbox" checked={makeBreaking} onChange={e => setMakeBreaking(e.target.checked)} /><span><strong>Set as Breaking</strong><small>Display this story in the hero box when published.</small></span></label>
              <label className="admin-checkbox"><input type="checkbox" checked={makeFeatured} onChange={e => setMakeFeatured(e.target.checked)} /><span><strong>Set as Featured</strong><small>Display this story in the Featured section below the hero.</small></span></label>
            </section>
          </aside>
        </div>
      </>}

      {successArticleUrl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4" role="dialog" aria-modal="true" aria-labelledby="article-success-title">
          <div className="glass w-full max-w-lg rounded-2xl border border-white/10 p-6 shadow-2xl">
            <div className="mb-4 flex items-start justify-between gap-4">
              <div>
                <CheckCircle className="mb-3 h-9 w-9 text-primary" />
                <h3 id="article-success-title" className="text-xl font-bold text-foreground">
                  Article published successfully
                </h3>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setSuccessArticleUrl("")}
                aria-label="Close publication confirmation"
                className="h-8 w-8 rounded-lg p-0 text-muted-foreground hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/5 p-3">
              <p className="break-all text-sm text-foreground">
                {successArticleUrl}
              </p>
            </div>
            <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="outline"
                onClick={copySuccessLink}
                className="rounded-xl gap-2 border-white/10"
              >
                <Copy className="h-4 w-4" />
                Copy Link
              </Button>
              <a
                href={successArticleUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <Button
                  type="button"
                  className="w-full rounded-xl gap-2 bg-primary hover:bg-primary/90 text-primary-foreground sm:w-auto"
                >
                  <ExternalLink className="h-4 w-4" />
                  Open Article
                </Button>
              </a>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

// ─── Shop Panel ─────────────────────────────────────────────────────────────

function ShopPanel() {
  const { data: products, refetch } = trpc.shop.listProducts.useQuery();
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [description, setDescription] = useState("");
  const [details, setDetails] = useState("");

  const updateProductCopy = trpc.shop.updateProductCopy.useMutation({
    onSuccess: () => {
      refetch();
      toast.success("Shop product updated");
    },
    onError: err => toast.error(err.message),
  });

  const editingProduct =
    products?.find(product => product.id === editingProductId) ??
    products?.[0] ??
    null;

  useEffect(() => {
    if (!editingProduct) return;
    setEditingProductId(editingProduct.id);
    setDescription(editingProduct.description);
    setDetails(editingProduct.details);
  }, [editingProduct?.id]);

  const handleSave = () => {
    if (!editingProduct) return;
    updateProductCopy.mutate({
      productId: editingProduct.id,
      description,
      details,
    });
  };

  return (
    <div className="animate-fade-in">
      <h2 className="text-xl font-bold text-foreground mb-4">Shop</h2>
      <p className="text-sm text-muted-foreground mb-6">
        Edit public product descriptions and review the Printful product data
        used by checkout.
      </p>

      {!editingProduct ? (
        <div className="glass rounded-2xl p-12 text-center">
          <ShoppingBag className="w-12 h-12 text-muted-foreground/30 mx-auto mb-4" />
          <p className="text-muted-foreground">No shop products configured.</p>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
          <div className="space-y-3">
            {products?.map(product => (
              <button
                key={product.id}
                type="button"
                onClick={() => setEditingProductId(product.id)}
                className={`glass w-full rounded-2xl p-4 text-left transition-colors ${
                  editingProduct.id === product.id
                    ? "border-primary/30 bg-primary/10"
                    : "hover:bg-white/[0.03]"
                }`}
              >
                <img
                  src={product.variants[0]?.mockupImageUrl}
                  alt=""
                  className="mb-4 aspect-square w-full rounded-xl bg-black/25 object-contain p-3"
                />
                <p className="text-sm font-semibold text-foreground">
                  {product.name}
                </p>
                <p className="text-xs text-muted-foreground">{product.price}</p>
              </button>
            ))}
          </div>

          <div className="glass rounded-2xl p-6">
            <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h3 className="text-lg font-semibold text-foreground">
                  {editingProduct.name}
                </h3>
                <p className="text-sm text-muted-foreground">
                  {editingProduct.brand} {editingProduct.model} •{" "}
                  {editingProduct.productType} • {editingProduct.price}
                </p>
                <a
                  href={`/shop/${editingProduct.id}`}
                  className="mt-2 inline-flex items-center gap-2 text-xs font-medium text-primary hover:text-primary/80"
                >
                  <Eye className="w-3 h-3" />
                  View public product page
                </a>
              </div>
              <Button
                onClick={handleSave}
                disabled={updateProductCopy.isPending}
                className="rounded-xl gap-2 bg-primary hover:bg-primary/90 text-primary-foreground"
              >
                <Save className="w-4 h-4" />
                {updateProductCopy.isPending ? "Saving..." : "Save Product"}
              </Button>
            </div>

            <div className="grid gap-5">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                  <p className="text-xs uppercase tracking-wider text-muted-foreground">
                    Sync Product
                  </p>
                  <p className="mt-1 text-sm font-semibold text-foreground">
                    {editingProduct.printfulSyncProductId}
                  </p>
                </div>
                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                  <p className="text-xs uppercase tracking-wider text-muted-foreground">
                    Catalog Product
                  </p>
                  <p className="mt-1 text-sm font-semibold text-foreground">
                    {editingProduct.printfulCatalogProductId}
                  </p>
                </div>
                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                  <p className="text-xs uppercase tracking-wider text-muted-foreground">
                    Variants
                  </p>
                  <p className="mt-1 text-sm font-semibold text-foreground">
                    {editingProduct.variants.length}
                  </p>
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2 block">
                  Public Description
                </label>
                <textarea
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                  rows={4}
                  maxLength={3000}
                  className="w-full px-4 py-3 rounded-xl bg-black/20 border border-white/10 text-foreground text-sm focus:outline-none focus:border-primary/50 focus:ring-1 focus:ring-primary/30 transition-all resize-none"
                />
                <p className="mt-2 text-xs text-muted-foreground">
                  {description.length}/3000
                </p>
              </div>

              <div>
                <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2 block">
                  Product Details
                </label>
                <textarea
                  value={details}
                  onChange={e => setDetails(e.target.value)}
                  rows={8}
                  maxLength={5000}
                  className="w-full px-4 py-3 rounded-xl bg-black/20 border border-white/10 text-foreground text-sm focus:outline-none focus:border-primary/50 focus:ring-1 focus:ring-primary/30 transition-all resize-none"
                />
                <p className="mt-2 text-xs text-muted-foreground">
                  {details.length}/5000
                </p>
              </div>

              <div>
                <p className="mb-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">
                  Printful Variants
                </p>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  {editingProduct.variants.map(variant => (
                    <div
                      key={variant.id}
                      className="rounded-xl border border-white/10 bg-white/[0.03] p-3"
                    >
                      <div className="mb-3 grid grid-cols-3 gap-2">
                        {variant.images.map(image => (
                          <img
                            key={image.id}
                            src={image.url}
                            alt=""
                            className="aspect-square w-full rounded-lg bg-black/20 object-contain p-2"
                          />
                        ))}
                      </div>
                      <p className="text-sm font-semibold text-foreground">
                        {variant.name}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Sync variant {variant.printfulSyncVariantId}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        External {variant.printfulExternalVariantId}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── World Panel ───────────────────────────────────────────────────────────

function WorldPanel() {
  const { data: profiles, refetch } = trpc.world.listProfiles.useQuery();
  const [editingProfileId, setEditingProfileId] = useState<string | null>(null);
  const [form, setForm] = useState<WorldProfileForm>({
    profileId: "",
    officialName: "",
    displayName: "",
    population: "",
    region: "",
    alliance: "",
    militaryStrength: "",
    rulingParty: "",
    communistParty: "",
    communistPartyUrl: "",
    researchTitle: "",
    researchUrl: "",
    description: "",
  });

  const updateProfile = trpc.world.updateProfile.useMutation({
    onSuccess: () => {
      refetch();
      toast.success("World profile updated");
    },
    onError: err => toast.error(err.message),
  });

  const editingProfile =
    profiles?.find(profile => profile.id === editingProfileId) ??
    profiles?.[0] ??
    null;

  useEffect(() => {
    if (!editingProfile) return;
    setEditingProfileId(editingProfile.id);
    setForm({
      profileId: editingProfile.id,
      officialName: editingProfile.officialName,
      displayName: editingProfile.displayName,
      population: editingProfile.population,
      region: editingProfile.region,
      alliance: editingProfile.alliance,
      militaryStrength: editingProfile.militaryStrength,
      rulingParty: editingProfile.rulingParty,
      communistParty: editingProfile.communistParty,
      communistPartyUrl: editingProfile.communistPartyUrl ?? "",
      researchTitle: editingProfile.researchTitle ?? "",
      researchUrl: editingProfile.researchUrl ?? "",
      description: editingProfile.description,
    });
  }, [editingProfile?.id]);

  const updateField = (field: keyof WorldProfileForm, value: string) => {
    setForm(current => ({ ...current, [field]: value }));
  };

  const handleSave = () => {
    if (!editingProfile) return;
    updateProfile.mutate(form);
  };

  const inputClass =
    "w-full px-4 py-3 rounded-xl bg-black/20 border border-white/10 text-foreground text-sm focus:outline-none focus:border-primary/50 focus:ring-1 focus:ring-primary/30 transition-all";

  return (
    <div className="animate-fade-in">
      <h2 className="text-xl font-bold text-foreground mb-4">World</h2>
      <p className="text-sm text-muted-foreground mb-6">
        Edit the country descriptions and details shown on the public
        interactive globe.
      </p>

      {!editingProfile ? (
        <div className="glass rounded-2xl p-12 text-center">
          <Globe2 className="w-12 h-12 text-muted-foreground/30 mx-auto mb-4" />
          <p className="text-muted-foreground">No world profiles configured.</p>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
          <div className="space-y-3">
            {profiles?.map(profile => (
              <button
                key={profile.id}
                type="button"
                onClick={() => setEditingProfileId(profile.id)}
                className={`glass w-full rounded-2xl p-4 text-left transition-colors ${
                  editingProfile.id === profile.id
                    ? "border-primary/30 bg-primary/10"
                    : "hover:bg-white/[0.03]"
                }`}
              >
                <p className="text-sm font-semibold text-foreground">
                  {profile.displayName}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {profile.officialName}
                </p>
                <p className="mt-3 text-[11px] uppercase tracking-wider text-white/34">
                  {profile.tag ??
                    (profile.iso3s.length > 1
                      ? "Territory group"
                      : profile.iso3s[0])}
                </p>
              </button>
            ))}
          </div>

          <div className="glass rounded-2xl p-6">
            <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h3 className="text-lg font-semibold text-foreground">
                  {editingProfile.officialName}
                </h3>
                <p className="text-sm text-muted-foreground">
                  {editingProfile.region}
                </p>
                <a
                  href="/globe"
                  className="mt-2 inline-flex items-center gap-2 text-xs font-medium text-primary hover:text-primary/80"
                >
                  <Eye className="w-3 h-3" />
                  View public globe page
                </a>
              </div>
              <Button
                onClick={handleSave}
                disabled={updateProfile.isPending}
                className="rounded-xl gap-2 bg-primary hover:bg-primary/90 text-primary-foreground"
              >
                <Save className="w-4 h-4" />
                {updateProfile.isPending ? "Saving..." : "Save Country"}
              </Button>
            </div>

            <div className="grid gap-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2 block">
                    Official Name
                  </label>
                  <input
                    value={form.officialName}
                    onChange={event =>
                      updateField("officialName", event.target.value)
                    }
                    maxLength={200}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2 block">
                    Display Name
                  </label>
                  <input
                    value={form.displayName}
                    onChange={event =>
                      updateField("displayName", event.target.value)
                    }
                    maxLength={120}
                    className={inputClass}
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2 block">
                    Population
                  </label>
                  <input
                    value={form.population}
                    onChange={event =>
                      updateField("population", event.target.value)
                    }
                    maxLength={500}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2 block">
                    Region
                  </label>
                  <input
                    value={form.region}
                    onChange={event =>
                      updateField("region", event.target.value)
                    }
                    maxLength={500}
                    className={inputClass}
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2 block">
                  Alliance
                </label>
                <input
                  value={form.alliance}
                  onChange={event =>
                    updateField("alliance", event.target.value)
                  }
                  maxLength={1000}
                  className={inputClass}
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2 block">
                    Research Title
                  </label>
                  <input
                    value={form.researchTitle}
                    onChange={event =>
                      updateField("researchTitle", event.target.value)
                    }
                    maxLength={300}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2 block">
                    Research Link
                  </label>
                  <input
                    value={form.researchUrl}
                    onChange={event =>
                      updateField("researchUrl", event.target.value)
                    }
                    maxLength={500}
                    className={inputClass}
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2 block">
                  Military Strength
                </label>
                <textarea
                  value={form.militaryStrength}
                  onChange={event =>
                    updateField("militaryStrength", event.target.value)
                  }
                  rows={3}
                  maxLength={1200}
                  className={`${inputClass} resize-none`}
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2 block">
                    Ruling Party
                  </label>
                  <textarea
                    value={form.rulingParty}
                    onChange={event =>
                      updateField("rulingParty", event.target.value)
                    }
                    rows={3}
                    maxLength={1000}
                    className={`${inputClass} resize-none`}
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2 block">
                    Communist Party
                  </label>
                  <input
                    value={form.communistParty}
                    onChange={event =>
                      updateField("communistParty", event.target.value)
                    }
                    maxLength={500}
                    className={inputClass}
                  />
                  <input
                    value={form.communistPartyUrl}
                    onChange={event =>
                      updateField("communistPartyUrl", event.target.value)
                    }
                    maxLength={500}
                    placeholder="Party website URL"
                    className={`${inputClass} mt-3`}
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2 block">
                  Description
                </label>
                <textarea
                  value={form.description}
                  onChange={event =>
                    updateField("description", event.target.value)
                  }
                  rows={7}
                  maxLength={3000}
                  className={`${inputClass} resize-none`}
                />
                <p className="mt-2 text-xs text-muted-foreground">
                  {form.description.length}/3000
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function formatAutomationDate(value: string | Date | null | undefined) {
  return value ? new Date(value).toLocaleString() : "—";
}

function AutomationPanel() {
  const { data, isLoading, refetch } = trpc.codexAutomation.status.useQuery();
  const [freshToken, setFreshToken] = useState("");
  const regenerateToken = trpc.codexAutomation.regenerateToken.useMutation({
    onSuccess: result => {
      setFreshToken(result.token);
      refetch();
      toast.success("Publisher token regenerated");
    },
    onError: err => toast.error(err.message),
  });
  const revokeToken = trpc.codexAutomation.revokeToken.useMutation({
    onSuccess: () => {
      refetch();
      toast.success("Publisher token revoked");
    },
    onError: err => toast.error(err.message),
  });
  const setEnabled = trpc.codexAutomation.setEnabled.useMutation({
    onSuccess: () => {
      refetch();
      toast.success("Automation setting updated");
    },
    onError: err => toast.error(err.message),
  });

  const copyToken = async () => {
    try {
      await navigator.clipboard.writeText(freshToken);
      toast.success("Token copied");
    } catch {
      toast.error("Could not copy token");
    }
  };

  if (isLoading) {
    return (
      <div className="p-8 text-center">
        <div className="w-8 h-8 border-2 border-primary/30 border-t-primary rounded-full animate-spin mx-auto" />
      </div>
    );
  }

  const activeToken = data?.activeToken;

  return (
    <div className="animate-fade-in">
      <h2 className="text-xl font-bold text-foreground mb-4">
        Codex Publisher Automation
      </h2>
      <p className="text-sm text-muted-foreground mb-6">
        Manage the restricted weekly RTSG News publisher API. Tokens can create
        drafts, upload article images, and publish news articles only.
      </p>

      <div className="grid gap-4 lg:grid-cols-4 mb-6">
        <div className="glass rounded-2xl p-5">
          <p className="text-xs uppercase tracking-wider text-muted-foreground mb-2">
            Status
          </p>
          <p className="text-lg font-semibold text-foreground">
            {data?.enabled ? "Enabled" : "Disabled"}
          </p>
        </div>
        <div className="glass rounded-2xl p-5">
          <p className="text-xs uppercase tracking-wider text-muted-foreground mb-2">
            Token
          </p>
          <p className="text-lg font-semibold text-foreground">
            {activeToken ? "Active" : "Not configured"}
          </p>
        </div>
        <div className="glass rounded-2xl p-5">
          <p className="text-xs uppercase tracking-wider text-muted-foreground mb-2">
            Last Publish
          </p>
          <p className="text-sm font-medium text-foreground">
            {formatAutomationDate(data?.lastPublication?.timestamp)}
          </p>
        </div>
        <div className="glass rounded-2xl p-5">
          <p className="text-xs uppercase tracking-wider text-muted-foreground mb-2">
            Next Eligible
          </p>
          <p className="text-sm font-medium text-foreground">
            {formatAutomationDate(data?.nextEligiblePublishDate)}
          </p>
        </div>
      </div>

      {freshToken && (
        <div className="glass rounded-2xl p-5 mb-6 border border-primary/30">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h3 className="font-semibold text-foreground mb-2">
                New token, shown once
              </h3>
              <p className="break-all rounded-xl bg-black/30 p-3 font-mono text-xs text-primary">
                {freshToken}
              </p>
            </div>
            <Button onClick={copyToken} className="rounded-xl gap-2">
              <Copy className="w-4 h-4" />
              Copy
            </Button>
          </div>
        </div>
      )}

      <div className="glass rounded-2xl p-5 mb-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="font-semibold text-foreground mb-1">
              Publisher Token
            </h3>
            <p className="text-sm text-muted-foreground">
              {activeToken
                ? `${activeToken.name} • last used ${formatAutomationDate(activeToken.lastUsedAt)}`
                : "Generate a token before scheduling the weekly publisher."}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant={data?.enabled ? "outline" : "default"}
              onClick={() => setEnabled.mutate({ enabled: !data?.enabled })}
              disabled={setEnabled.isPending}
              className="rounded-xl gap-2"
            >
              {data?.enabled ? (
                <Ban className="w-4 h-4" />
              ) : (
                <Power className="w-4 h-4" />
              )}
              {data?.enabled ? "Disable" : "Enable"}
            </Button>
            {activeToken && (
              <Button
                variant="outline"
                onClick={() => revokeToken.mutate({ tokenId: activeToken.id })}
                disabled={revokeToken.isPending}
                className="rounded-xl gap-2"
              >
                <KeyRound className="w-4 h-4" />
                Revoke
              </Button>
            )}
            <Button
              onClick={() => regenerateToken.mutate()}
              disabled={regenerateToken.isPending}
              className="rounded-xl gap-2"
            >
              <RefreshCw className="w-4 h-4" />
              Regenerate
            </Button>
          </div>
        </div>
      </div>

      <div className="glass rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/5">
          <h3 className="font-semibold text-foreground">Recent API Actions</h3>
          <p className="text-sm text-muted-foreground">
            Drafts, publishes, image uploads, and failures from the publisher
            API.
          </p>
        </div>
        {data?.logs && data.logs.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-white/5">
                  <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Time
                  </th>
                  <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Action
                  </th>
                  <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Token
                  </th>
                  <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Article
                  </th>
                  <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Result
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.logs.map(log => (
                  <tr
                    key={log.id}
                    className="border-b border-white/5 last:border-0"
                  >
                    <td className="px-5 py-4 text-sm text-muted-foreground whitespace-nowrap">
                      {formatAutomationDate(log.timestamp)}
                    </td>
                    <td className="px-5 py-4 text-sm font-medium text-foreground whitespace-nowrap">
                      {log.action}
                    </td>
                    <td className="px-5 py-4 text-sm text-muted-foreground whitespace-nowrap">
                      {log.tokenName || log.tokenId || "—"}
                    </td>
                    <td className="px-5 py-4 text-sm text-muted-foreground whitespace-nowrap">
                      {log.articleId ? `#${log.articleId}` : "—"}
                    </td>
                    <td className="px-5 py-4 text-sm">
                      {log.success ? (
                        <span className="text-green-400">Success</span>
                      ) : (
                        <span className="text-destructive">
                          {log.errorMessage || "Failed"}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-12 text-center">
            <Bot className="w-12 h-12 text-muted-foreground/30 mx-auto mb-4" />
            <p className="text-muted-foreground">
              No publisher API actions yet.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

// Settings Panel Component
function SettingsPanel() {
  const { data: settingsData, isLoading: constructionLoading } =
    trpc.settings.getConstructionMode.useQuery();
  const {
    data: popupData,
    isLoading: popupLoading,
    refetch: refetchPopup,
  } = trpc.settings.getHomepagePopup.useQuery();
  const [popupEnabled, setPopupEnabled] = useState(false);
  const [popupMessage, setPopupMessage] = useState("");

  useEffect(() => {
    if (!popupData) return;
    setPopupEnabled(popupData.enabled);
    setPopupMessage(popupData.message);
  }, [popupData]);

  const setConstructionMode = trpc.settings.setConstructionMode.useMutation({
    onSuccess: () => {
      toast.success("Site settings updated");
    },
    onError: () => {
      toast.error("Failed to update settings");
    },
  });

  const setHomepagePopup = trpc.settings.setHomepagePopup.useMutation({
    onSuccess: () => {
      refetchPopup();
      toast.success("Homepage popup settings saved");
    },
    onError: err => {
      toast.error(err.message || "Failed to save homepage popup settings");
    },
  });

  const isUnderConstruction = settingsData?.isUnderConstruction ?? true;

  const handleToggleConstruction = () => {
    setConstructionMode.mutate(
      { isUnderConstruction: !isUnderConstruction },
      {
        onSuccess: () => {
          // Refresh the page to reflect the change
          window.location.reload();
        },
      }
    );
  };

  const handleSaveHomepagePopup = () => {
    setHomepagePopup.mutate({
      enabled: popupEnabled,
      message: popupMessage,
    });
  };

  if (constructionLoading || popupLoading) {
    return (
      <div className="glass rounded-2xl p-8 text-center">
        <div className="w-8 h-8 border-2 border-primary/30 border-t-primary rounded-full animate-spin mx-auto" />
      </div>
    );
  }

  return (
    <div className="glass rounded-2xl p-6 border border-white/5">
      <h2 className="text-xl font-bold text-foreground mb-6 flex items-center gap-2">
        <Settings className="w-5 h-5 text-primary" />
        Site Settings
      </h2>

      <div className="space-y-6">
        <ArchiveAdmin />
        {/* Construction Mode Toggle */}
        <div className="flex items-center justify-between p-4 rounded-xl bg-white/5 border border-white/10">
          <div>
            <h3 className="font-semibold text-foreground mb-1">
              Construction Mode
            </h3>
            <p className="text-sm text-muted-foreground">
              {isUnderConstruction
                ? "Site is currently under construction. Only admins can see the full site."
                : "Site is live. All users can access the full site."}
            </p>
          </div>
          <Button
            onClick={handleToggleConstruction}
            disabled={setConstructionMode.isPending}
            className={`rounded-lg px-4 py-2 ${
              isUnderConstruction
                ? "bg-yellow-500/20 text-yellow-400 hover:bg-yellow-500/30"
                : "bg-green-500/20 text-green-400 hover:bg-green-500/30"
            }`}
          >
            {setConstructionMode.isPending ? (
              <div className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
            ) : isUnderConstruction ? (
              "Launch Site"
            ) : (
              "Enable Construction"
            )}
          </Button>
        </div>

        {/* Homepage Popup */}
        <div className="p-4 rounded-xl bg-white/5 border border-white/10">
          <div className="flex flex-col gap-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="font-semibold text-foreground mb-1">
                  Homepage Popup Message
                </h3>
                <p className="text-sm text-muted-foreground">
                  Show a dismissible popup over the homepage with a blurred
                  background. Leave the message empty to prevent it from
                  appearing.
                </p>
              </div>
              <label className="flex items-center gap-2 rounded-lg bg-black/20 px-3 py-2 text-sm text-foreground cursor-pointer border border-white/10 shrink-0">
                <input
                  type="checkbox"
                  checked={popupEnabled}
                  onChange={e => setPopupEnabled(e.target.checked)}
                  className="accent-primary"
                />
                Enabled
              </label>
            </div>

            <div>
              <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2 block">
                Popup Message
              </label>
              <textarea
                value={popupMessage}
                onChange={e => setPopupMessage(e.target.value)}
                rows={6}
                maxLength={2000}
                placeholder="Write the announcement or warning users should see when they visit the homepage..."
                className="w-full px-4 py-3 rounded-xl bg-black/20 border border-white/10 text-foreground text-sm focus:outline-none focus:border-primary/50 focus:ring-1 focus:ring-primary/30 transition-all resize-none"
              />
              <div className="flex items-center justify-between mt-2 text-xs text-muted-foreground">
                <span>
                  Current status:{" "}
                  <strong
                    className={
                      popupEnabled && popupMessage.trim()
                        ? "text-green-400"
                        : "text-yellow-400"
                    }
                  >
                    {popupEnabled && popupMessage.trim()
                      ? "Visible on homepage"
                      : "Hidden"}
                  </strong>
                </span>
                <span>{popupMessage.length}/2000</span>
              </div>
            </div>

            <div className="flex justify-end">
              <Button
                onClick={handleSaveHomepagePopup}
                disabled={setHomepagePopup.isPending}
                className="rounded-xl gap-2 bg-primary hover:bg-primary/90 text-primary-foreground transition-transform duration-150 active:scale-[0.97]"
              >
                <Save className="w-4 h-4" />
                {setHomepagePopup.isPending
                  ? "Saving..."
                  : "Save Popup Settings"}
              </Button>
            </div>
          </div>
        </div>

        {/* Status Indicator */}
        <div className="p-4 rounded-xl bg-primary/5 border border-primary/20">
          <div className="flex items-center gap-2 text-sm text-foreground">
            <div
              className={`w-2 h-2 rounded-full ${
                isUnderConstruction ? "bg-yellow-400" : "bg-green-400"
              }`}
            />
            <span>
              Current Status:{" "}
              <strong>
                {isUnderConstruction ? "Under Construction" : "Live"}
              </strong>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
