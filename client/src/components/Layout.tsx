import MobileScrollEdges from "./MobileScrollEdges";
import { useAuth } from "@/_core/hooks/useAuth";
import { getLoginUrl } from "@/const";
import { Link, useLocation } from "wouter";
import {
  Bell,
  FileText,
  Globe2,
  Heart,
  Home,
  LogIn,
  LogOut,
  Menu,
  Newspaper,
  PenLine,
  Shield,
  ShoppingBag,
  User,
  MessageSquare,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";

const navItems = [
  { label: "Articles", href: "/articles" },
  { label: "About", href: "/about" },
  { label: "Contact", href: "/contact" },
  { label: "Resources", href: "/resources" },
  { label: "News", href: "https://news.rtsg.org", external: true },
  { label: "World", href: "/globe" },
  { label: "Shop", href: "/shop" },
  { label: "Donate", href: "/donate" },
];

const mobileNavItems = [
  { label: "Home", href: "/", icon: Home },
  { label: "Articles", href: "/articles", icon: FileText },
  { label: "Write Article", href: "/articles/new", icon: PenLine },
  { label: "Resources", href: "/resources", icon: FileText },
  {
    label: "News",
    href: "https://news.rtsg.org",
    icon: Newspaper,
    external: true,
  },
  { label: "World", href: "/globe", icon: Globe2 },
  { label: "Shop", href: "/shop", icon: ShoppingBag },
  { label: "Donate", href: "/donate", icon: Heart },
  { label: "About", href: "/about", icon: Shield },
  { label: "Contact", href: "/contact", icon: User },
];

function formatNotificationTime(value: string | Date) {
  const date = new Date(value);
  const diffMs = Date.now() - date.getTime();
  const diffMinutes = Math.floor(diffMs / (60 * 1000));

  if (diffMinutes < 1) return "Just now";
  if (diffMinutes < 60) return `${diffMinutes}m ago`;

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours}h ago`;

  return date.toLocaleDateString();
}

function getNotificationMessage(notification: { type: string; actorName: string | null }) {
  const actorName = notification.actorName || "Someone";

  if (notification.type === "comment_mention") {
    return (
      <>
        <span className="font-semibold">{actorName}</span> mentioned you in a comment.
      </>
    );
  }

  return (
    <>
      <span className="font-semibold">{actorName}</span> commented on your article.
    </>
  );
}

export default function Layout({ children }: { children: React.ReactNode }) {
  const { user, isAuthenticated, logout } = useAuth();
  const [location, navigate] = useLocation();
  const utils = trpc.useUtils();

  const notificationsQuery = trpc.notifications.list.useQuery(undefined, {
    enabled: isAuthenticated,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });

  const markNotificationRead = trpc.notifications.markRead.useMutation({
    onSuccess: () => {
      utils.notifications.list.invalidate();
    },
  });

  const markAllNotificationsRead = trpc.notifications.markAllRead.useMutation({
    onSuccess: () => {
      utils.notifications.list.invalidate();
    },
  });

  const notifications = notificationsQuery.data?.items ?? [];
  const unreadNotificationCount = notificationsQuery.data?.unreadCount ?? 0;

  const openNotification = (notification: { id: number; articleId: number }) => {
    markNotificationRead.mutate({ id: notification.id });
    navigate(`/articles/${notification.articleId}`);
  };

  // Hide nav only on admin pages
  const isAdminPage = location.startsWith("/admin");
  const isNewsPage = location.startsWith("/news") || (typeof window !== "undefined" && window.location.hostname === "news.rtsg.org");
  const showNav = !isAdminPage && !isNewsPage;
  const isEditorialPage = showNav && (location === "/" || location === "/about");

  const isActive = (href: string) =>
    !href.startsWith("http") &&
    (location === href ||
      (href === "/articles" && location.startsWith("/articles")) ||
      (href === "/resources" && (location === "/library" || location.startsWith("/resources/"))) ||
      (href === "/globe" && location.startsWith("/globe")) ||
      (href === "/shop" && location.startsWith("/shop")) ||
      (href === "/donate" && location.startsWith("/donate")));

  const NavLink = ({
    item,
    children,
  }: {
    item: { href: string; external?: boolean };
    children: React.ReactNode;
  }) =>
    item.external || item.href.startsWith("http") ? (
      <a href={item.href}>{children}</a>
    ) : (
      <Link href={item.href}>{children}</Link>
    );

  if (location === "/archive" || location.startsWith("/archive/")) return <>{children}</>;

  return (
    <div className={`min-h-screen flex flex-col ${isEditorialPage ? "editorial-layout" : ""}`}>
      {isEditorialPage && <MobileScrollEdges page={location} />}
      {showNav && (
        <header className="fixed top-0 left-0 right-0 z-50 site-header">
          <nav className="glass site-nav mx-3 mt-3 rounded-2xl px-4 py-3 flex items-center justify-between sm:mx-4 sm:mt-4 sm:px-6">
            {/* Logo */}
            <Link href="/" className="flex min-w-0 items-center gap-2 group">
              <img
                src="https://rs.rtsg.org/whiteandredrtsg_c075c4b3.png"
                alt="RTSG"
                className="w-8 h-8 rounded-lg shrink-0"
              />
              <span className="font-semibold text-foreground tracking-tight">
                RTSG
              </span>
            </Link>

            {/* Desktop Navigation Links */}
            <div className="hidden xl:flex items-center gap-1">
              {navItems.map(item => (
                <NavLink key={item.href} item={item}>
                  <span
                    className={`px-3 py-2 rounded-xl text-sm font-medium transition-all duration-200 ${
                      isActive(item.href)
                        ? "text-primary bg-primary/10"
                        : "text-muted-foreground hover:text-foreground hover:bg-white/5"
                    } ${item.href === "/donate" ? "nav-donate-glow" : ""}`}
                  >
                    {item.label}
                  </span>
                </NavLink>
              ))}
            </div>

            {/* Desktop Auth Section */}
            <div className="hidden xl:flex items-center gap-2">
              {isAuthenticated && user ? (
                <>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="relative rounded-xl hover:bg-white/5"
                        aria-label="Open notifications"
                      >
                        <Bell className="w-4 h-4 text-muted-foreground" />
                        {unreadNotificationCount > 0 && (
                          <span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-bold leading-none text-white shadow-[0_0_14px_rgba(255,20,55,0.65)]">
                            {unreadNotificationCount > 9 ? "9+" : unreadNotificationCount}
                          </span>
                        )}
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      align="end"
                      className="glass w-80 border-white/10 bg-black/90 p-0 backdrop-blur-xl"
                    >
                      <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
                        <p className="text-sm font-semibold text-foreground">Notifications</p>
                        {unreadNotificationCount > 0 && (
                          <button
                            type="button"
                            onClick={() => markAllNotificationsRead.mutate()}
                            className="text-xs text-primary hover:text-primary/80"
                          >
                            Mark all read
                          </button>
                        )}
                      </div>
                      <div className="max-h-96 overflow-y-auto py-1">
                        {notifications.length > 0 ? (
                          notifications.map((notification) => (
                            <DropdownMenuItem
                              key={notification.id}
                              onClick={() => openNotification(notification)}
                              className="cursor-pointer gap-3 px-4 py-3 text-left focus:bg-white/5"
                            >
                              <div className={`mt-0.5 h-2 w-2 rounded-full shrink-0 ${notification.isRead ? "bg-white/20" : "bg-primary"}`} />
                              <div className="min-w-0">
                                <p className="text-sm leading-snug text-foreground">
                                  {getNotificationMessage(notification)}
                                </p>
                                <p className="mt-1 truncate text-xs text-muted-foreground">
                                  {notification.articleTitle || "Open article"}
                                </p>
                                <p className="mt-1 text-[11px] text-muted-foreground/80">
                                  {formatNotificationTime(notification.createdAt)}
                                </p>
                              </div>
                            </DropdownMenuItem>
                          ))
                        ) : (
                          <div className="px-4 py-8 text-center">
                            <MessageSquare className="mx-auto mb-2 h-5 w-5 text-muted-foreground" />
                            <p className="text-sm text-muted-foreground">No notifications yet.</p>
                          </div>
                        )}
                      </div>
                    </DropdownMenuContent>
                  </DropdownMenu>

                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        className="flex items-center gap-2 rounded-xl hover:bg-white/5 px-3"
                      >
                        <div className="w-7 h-7 rounded-full bg-primary/20 border border-primary/30 flex items-center justify-center">
                          <User className="w-3.5 h-3.5 text-primary" />
                        </div>
                        <span className="text-sm font-medium text-foreground hidden sm:block">
                          {user.name || "User"}
                        </span>
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      align="end"
                      className="glass border-white/10 bg-black/90 backdrop-blur-xl w-48"
                    >
                      <div className="px-3 py-2">
                        <p className="text-sm font-medium text-foreground">
                          {user.name}
                        </p>
                        <p className="text-xs text-muted-foreground break-all">
                          {user.email}
                        </p>
                        {user.role !== "user" && (
                          <span className="inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider bg-primary/20 text-primary border border-primary/30">
                            <Shield className="w-2.5 h-2.5" />
                            {user.role}
                          </span>
                        )}
                      </div>
                      <DropdownMenuSeparator className="bg-white/10" />
                      <DropdownMenuItem
                        onClick={() => navigate("/profile")}
                        className="text-muted-foreground hover:text-foreground cursor-pointer"
                      >
                        <User className="w-4 h-4 mr-2" />
                        Profile
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={logout}
                        className="text-muted-foreground hover:text-foreground cursor-pointer"
                      >
                        <LogOut className="w-4 h-4 mr-2" />
                        Sign Out
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </>
              ) : (
                <a href={getLoginUrl()}>
                  <Button
                    variant="ghost"
                    className="rounded-xl hover:bg-white/5 text-muted-foreground hover:text-foreground gap-2"
                  >
                    <LogIn className="w-4 h-4" />
                    <span className="text-sm">Sign In</span>
                  </Button>
                </a>
              )}
            </div>

            {/* Mobile Sidebar Trigger */}
            <div className="xl:hidden">
              <Sheet>
                <SheetTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-11 w-11 rounded-xl border border-white/10 bg-white/5 hover:bg-white/10"
                    aria-label="Open navigation menu"
                  >
                    <Menu className="w-5 h-5" />
                  </Button>
                </SheetTrigger>
                <SheetContent
                  side="right"
                  className="glass editorial-menu w-[86vw] max-w-[360px] border-white/10 bg-black/90 px-0 py-0 backdrop-blur-2xl"
                >
                  <SheetHeader className="border-b border-white/10 px-5 py-5 text-left">
                    <div className="flex items-center gap-3 pr-10">
                      <img
                        src="https://rs.rtsg.org/whiteandredrtsg_c075c4b3.png"
                        alt="RTSG"
                        className="w-9 h-9 rounded-lg"
                      />
                      <div>
                        <SheetTitle>RTSG</SheetTitle>
                        <SheetDescription>Navigation</SheetDescription>
                      </div>
                    </div>
                  </SheetHeader>

                  <div className="flex-1 overflow-y-auto px-3 py-4">
                    <div className="space-y-1">
                      {mobileNavItems.map(item => {
                        const Icon = item.icon;
                        const content = (
                          <span
                            className={`flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium transition-colors ${
                              isActive(item.href)
                                ? "bg-primary/15 text-primary"
                                : "text-muted-foreground hover:bg-white/5 hover:text-foreground"
                            } ${item.href === "/donate" ? "nav-donate-glow" : ""}`}
                          >
                            <Icon className="w-4 h-4 shrink-0" />
                            {item.label}
                          </span>
                        );

                        return (
                          <SheetClose key={item.href} asChild>
                            {item.external || item.href.startsWith("http") ? (
                              <a href={item.href}>{content}</a>
                            ) : (
                              <Link href={item.href}>{content}</Link>
                            )}
                          </SheetClose>
                        );
                      })}
                    </div>

                    <div className="my-4 h-px bg-white/10" />

                    {isAuthenticated && user ? (
                      <div className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.03] p-3">
                        <div className="flex items-start gap-3">
                          <div className="w-9 h-9 rounded-full bg-primary/20 border border-primary/30 flex items-center justify-center shrink-0">
                            <User className="w-4 h-4 text-primary" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-foreground truncate">
                              {user.name || "User"}
                            </p>
                            <p className="text-xs text-muted-foreground break-all">
                              {user.email}
                            </p>
                            {user.role !== "user" && (
                              <span className="inline-flex items-center gap-1 mt-2 px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider bg-primary/20 text-primary border border-primary/30">
                                <Shield className="w-2.5 h-2.5" />
                                {user.role}
                              </span>
                            )}
                          </div>
                        </div>

                        <SheetClose asChild>
                          <Button
                            variant="ghost"
                            onClick={() => navigate("/profile")}
                            className="w-full justify-start rounded-xl text-muted-foreground hover:bg-white/5 hover:text-foreground"
                          >
                            <User className="w-4 h-4 mr-2" />
                            Profile
                          </Button>
                        </SheetClose>

                        <div className="rounded-xl border border-white/10 bg-black/20 p-2">
                          <div className="mb-2 flex items-center justify-between px-1">
                            <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                              <Bell className="h-4 w-4 text-primary" />
                              Notifications
                              {unreadNotificationCount > 0 && (
                                <span className="rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
                                  {unreadNotificationCount > 9 ? "9+" : unreadNotificationCount}
                                </span>
                              )}
                            </div>
                            {unreadNotificationCount > 0 && (
                              <button
                                type="button"
                                onClick={() => markAllNotificationsRead.mutate()}
                                className="text-xs text-primary"
                              >
                                Mark read
                              </button>
                            )}
                          </div>

                          {notifications.length > 0 ? (
                            <div className="space-y-1">
                              {notifications.slice(0, 3).map((notification) => (
                                <SheetClose key={notification.id} asChild>
                                  <button
                                    type="button"
                                    onClick={() => openNotification(notification)}
                                    className="flex w-full items-start gap-2 rounded-lg px-2 py-2 text-left hover:bg-white/5"
                                  >
                                    <span className={`mt-1.5 h-2 w-2 rounded-full shrink-0 ${notification.isRead ? "bg-white/20" : "bg-primary"}`} />
                                    <span className="min-w-0">
                                      <span className="block text-xs leading-snug text-foreground">
                                        {getNotificationMessage(notification)}
                                      </span>
                                      <span className="mt-1 block truncate text-[11px] text-muted-foreground">
                                        {notification.articleTitle || "Open article"}
                                      </span>
                                    </span>
                                  </button>
                                </SheetClose>
                              ))}
                            </div>
                          ) : (
                            <p className="px-1 py-3 text-xs text-muted-foreground">No notifications yet.</p>
                          )}
                        </div>

                        <SheetClose asChild>
                          <Button
                            variant="ghost"
                            onClick={logout}
                            className="w-full justify-start rounded-xl text-muted-foreground hover:bg-white/5 hover:text-foreground"
                          >
                            <LogOut className="w-4 h-4 mr-2" />
                            Sign Out
                          </Button>
                        </SheetClose>
                      </div>
                    ) : (
                      <a href={getLoginUrl()}>
                        <Button className="w-full rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground">
                          <LogIn className="w-4 h-4 mr-2" />
                          Sign In
                        </Button>
                      </a>
                    )}
                  </div>
                </SheetContent>
              </Sheet>
            </div>
          </nav>
        </header>
      )}

      <main className={`flex-1 ${showNav ? "pt-24 sm:pt-28" : ""} ${isEditorialPage ? "editorial-main" : ""}`}>
        {children}
      </main>

      {isNewsPage && !isAdminPage && (
        <footer className="border-t border-[#3b0b16] bg-[#070607] px-4 py-6 text-center text-xs font-semibold text-[#f6f1ea]/65">
          <nav aria-label="Publisher information" className="flex flex-wrap justify-center gap-5">
            <a href="https://rtsg.org/about" className="hover:text-white">About RTSG</a>
            <a href="https://rtsg.org/contact" className="hover:text-white">Contact</a>
          </nav>
        </footer>
      )}
      {showNav && (
        <footer className={`border-t border-white/5 py-8 ${isEditorialPage ? "editorial-footer mt-0" : "mt-16"}`}>
          <div className="container text-center text-sm text-muted-foreground">
            <p>&copy; {new Date().getFullYear()} RTSG. All rights reserved.</p>
          </div>
        </footer>
      )}
    </div>
  );
}
