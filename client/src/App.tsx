import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/NotFound";
import { Route, Switch, useLocation } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";
import { useAuth } from "./_core/hooks/useAuth";
import { trpc } from "./lib/trpc";
import { lazy, Suspense, useLayoutEffect, useState } from "react";
import { X, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import Layout from "./components/Layout";
import ArchiveLocked from "./pages/ArchiveLocked";
import { ARCHIVE_UNDER_CONSTRUCTION } from "@shared/archiveAvailability";
import { getNewsCategoryBySlug } from "@shared/newsCategories";

const Home = lazy(() => import("./pages/Home"));
const Articles = lazy(() => import("./pages/Articles"));
const ArticleNew = lazy(() => import("./pages/ArticleNew"));
const ArticleDetail = lazy(() => import("./pages/ArticleDetail"));
const ArticleEdit = lazy(() => import("./pages/ArticleEdit"));
const About = lazy(() => import("./pages/About"));
const Contact = lazy(() => import("./pages/Contact"));
const Resources = lazy(() => import("./pages/Resources"));
const Library = lazy(() => import("./pages/Library"));
const PdfReader = lazy(() => import("./pages/PdfReader"));
const Shop = lazy(() => import("./pages/Shop"));
const ShopProduct = lazy(() => import("./pages/ShopProduct"));
const Donate = lazy(() => import("./pages/Donate"));
const DonateStatus = lazy(() => import("./pages/DonateStatus"));
const AdminLogin = lazy(() => import("./pages/AdminLogin"));
const AdminDashboard = lazy(() => import("./pages/AdminDashboard"));
const Profile = lazy(() => import("./pages/Profile"));
const UserProfile = lazy(() => import("./pages/UserProfile"));
const UnderConstruction = lazy(() => import("./pages/UnderConstruction"));
const Login = lazy(() => import("./pages/Login"));
const ForgotPassword = lazy(() => import("./pages/ForgotPassword"));
const ResetPassword = lazy(() => import("./pages/ResetPassword"));
const News = lazy(() => import("./pages/News"));
const NewsCategoryPage = lazy(() =>
  import("./pages/News").then(module => ({ default: module.NewsCategoryPage }))
);
const NewsSearchPage = lazy(() =>
  import("./pages/News").then(module => ({ default: module.NewsSearchPage }))
);
const NewsArticleDetail = lazy(() => import("./pages/NewsArticleDetail"));
const NewsArticlePreview = lazy(() => import("./pages/NewsArticlePreview"));
const Minecraft = lazy(() => import("./pages/Minecraft"));
const Archive = lazy(() => import("./pages/Archive"));
const Rules = lazy(() => import("./pages/Rules"));
const Globe = lazy(() => import("./pages/Globe"));

function RouteFallback() {
  return (
    <div className="min-h-[80vh] flex items-center justify-center">
      <div className="w-8 h-8 border-2 border-primary/30 border-t-primary rounded-full animate-spin" />
    </div>
  );
}

function AdminRouter() {
  return (
    <Switch>
      <Route path="/" component={Home} />
      <Route path="/news" component={News} />
      <Route path="/news/search" component={NewsSearchPage} />
      <Route path="/news/preview" component={NewsArticlePreview} />
      <Route path="/news/articles/:id/:slug" component={NewsArticleDetail} />
      <Route path="/news/articles/:id" component={NewsArticleDetail} />
      <Route path="/news/:categorySlug" component={NewsCategoryPage} />
      <Route path="/login" component={Login} />
      <Route path="/forgot-password" component={ForgotPassword} />
      <Route path="/reset-password" component={ResetPassword} />
      <Route path="/articles" component={Articles} />
      <Route path="/articles/new" component={ArticleNew} />
      <Route path="/articles/:id/edit" component={ArticleEdit} />
      <Route path="/articles/:id" component={ArticleDetail} />
      <Route path="/about" component={About} />
      <Route path="/contact" component={Contact} />
      <Route path="/resources/pdf" component={PdfReader} />
      <Route path="/resources" component={Resources} />
      <Route path="/library" component={Library} />
      <Route path="/minecraft" component={Minecraft} />
      <Route path="/rules" component={Rules} />
      <Route path="/shop/:productId" component={ShopProduct} />
      <Route path="/shop" component={Shop} />
      <Route path="/donate/success" component={DonateStatus} />
      <Route path="/donate/cancel" component={DonateStatus} />
      <Route path="/donate" component={Donate} />
      <Route path="/globe" component={Globe} />
      <Route path="/users/:id" component={UserProfile} />
      <Route path="/profile" component={Profile} />
      <Route path="/admin" component={AdminLogin} />
      <Route path="/admin/dashboard" component={AdminDashboard} />
      <Route path="/404" component={NotFound} />
      <Route component={NotFound} />
    </Switch>
  );
}

function PublicRouter() {
  return (
    <Switch>
      <Route path="/" component={Home} />
      <Route path="/news" component={News} />
      <Route path="/news/search" component={NewsSearchPage} />
      <Route path="/news/preview" component={NewsArticlePreview} />
      <Route path="/news/articles/:id/:slug" component={NewsArticleDetail} />
      <Route path="/news/articles/:id" component={NewsArticleDetail} />
      <Route path="/news/:categorySlug" component={NewsCategoryPage} />
      <Route path="/login" component={Login} />
      <Route path="/forgot-password" component={ForgotPassword} />
      <Route path="/reset-password" component={ResetPassword} />
      <Route path="/articles" component={Articles} />
      <Route path="/articles/new" component={ArticleNew} />
      <Route path="/articles/:id/edit" component={ArticleEdit} />
      <Route path="/articles/:id" component={ArticleDetail} />
      <Route path="/about" component={About} />
      <Route path="/contact" component={Contact} />
      <Route path="/resources/pdf" component={PdfReader} />
      <Route path="/resources" component={Resources} />
      <Route path="/library" component={Library} />
      <Route path="/minecraft" component={Minecraft} />
      <Route path="/rules" component={Rules} />
      <Route path="/shop/:productId" component={ShopProduct} />
      <Route path="/shop" component={Shop} />
      <Route path="/donate/success" component={DonateStatus} />
      <Route path="/donate/cancel" component={DonateStatus} />
      <Route path="/donate" component={Donate} />
      <Route path="/globe" component={Globe} />
      <Route path="/users/:id" component={UserProfile} />
      <Route path="/profile" component={Profile} />
      <Route path="/admin" component={AdminLogin} />
      <Route path="/admin/dashboard" component={AdminDashboard} />
      <Route path="/404" component={NotFound} />
      <Route component={NotFound} />
    </Switch>
  );
}

function ConstructionRouter() {
  return (
    <Switch>
      <Route path="/news" component={News} />
      <Route path="/news/search" component={NewsSearchPage} />
      <Route path="/news/preview" component={NewsArticlePreview} />
      <Route path="/news/articles/:id/:slug" component={NewsArticleDetail} />
      <Route path="/news/articles/:id" component={NewsArticleDetail} />
      <Route path="/news/:categorySlug" component={NewsCategoryPage} />
      <Route path="/login" component={Login} />
      <Route path="/forgot-password" component={ForgotPassword} />
      <Route path="/reset-password" component={ResetPassword} />
      <Route path="/resources/pdf" component={PdfReader} />
      <Route path="/resources" component={Resources} />
      <Route path="/library" component={Library} />
      <Route path="/shop/:productId" component={ShopProduct} />
      <Route path="/shop" component={Shop} />
      <Route path="/minecraft" component={Minecraft} />
      <Route path="/rules" component={Rules} />
      <Route path="/donate/success" component={DonateStatus} />
      <Route path="/donate/cancel" component={DonateStatus} />
      <Route path="/donate" component={Donate} />
      <Route path="/globe" component={Globe} />
      <Route path="/users/:id" component={UserProfile} />
      <Route path="/admin" component={AdminLogin} />
      <Route path="/admin/dashboard" component={AdminDashboard} />
      <Route component={UnderConstruction} />
    </Switch>
  );
}

function NewsSubdomainRouter() {
  return (
    <Switch>
      <Route path="/" component={News} />
      <Route path="/search" component={NewsSearchPage} />
      <Route path="/preview" component={NewsArticlePreview} />
      <Route path="/articles/:id/:slug" component={NewsArticleDetail} />
      <Route path="/articles/:id" component={NewsArticleDetail} />
      <Route path="/login" component={Login} />
      <Route path="/forgot-password" component={ForgotPassword} />
      <Route path="/reset-password" component={ResetPassword} />
      <Route path="/profile" component={Profile} />
      <Route path="/users/:id" component={UserProfile} />
      <Route path="/admin" component={AdminLogin} />
      <Route path="/admin/dashboard" component={AdminDashboard} />
      <Route path="/:categorySlug" component={NewsCategoryPage} />
      <Route component={NotFound} />
    </Switch>
  );
}

function isNewsSubdomain() {
  if (typeof window === "undefined") return false;
  return window.location.hostname === "news.rtsg.org";
}

function AppRouter() {
  const [location] = useLocation();
  const { user, loading: authLoading } = useAuth();
  const isAdmin = user?.role === "admin";

  // Check construction mode from database
  const { data: settingsData, isLoading: settingsLoading } =
    trpc.settings.getConstructionMode.useQuery();
  const isUnderConstruction = settingsData?.isUnderConstruction ?? true;

  const loading = authLoading || settingsLoading;

  // Public news is always available, regardless of login or construction
  // settings. Do not gate the server-provided news content on those API calls.
  const newsPath = location.replace(/\/+$/, "") || "/";
  const newsSubdomain = isNewsSubdomain();
  if (newsSubdomain && (
    newsPath === "/" || newsPath.startsWith("/articles/") ||
    newsPath === "/preview" || newsPath === "/search" ||
    getNewsCategoryBySlug(newsPath.slice(1))
  )) {
    return <NewsSubdomainRouter />;
  }
  if (!newsSubdomain && (newsPath === "/news" || newsPath.startsWith("/news/"))) {
    return <PublicRouter />;
  }

  // Home and About are public when construction mode is off. Authentication
  // should never hold their content behind a spinner (including for crawlers).
  // When construction mode is on, the existing admin-only gate still applies.
  if (!settingsLoading && !isUnderConstruction && !newsSubdomain &&
      (newsPath === "/" || newsPath === "/about")) {
    return <PublicRouter />;
  }

  if (loading) {
    return (
      <div className="min-h-[80vh] flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-primary/30 border-t-primary rounded-full animate-spin" />
      </div>
    );
  }

  if (location === "/archive" || location.startsWith("/archive/")) return <Archive />;

  if (isNewsSubdomain()) {
    return <NewsSubdomainRouter />;
  }

  // If under construction and not admin, show construction page
  if (isUnderConstruction && !isAdmin) {
    return <ConstructionRouter />;
  }

  // If admin, show full site
  if (isAdmin) {
    return <AdminRouter />;
  }

  // If not under construction and not admin, show full site
  return <PublicRouter />;
}

function SiteWidePopup() {
  const [location] = useLocation();
  const { data: popup } = trpc.settings.getHomepagePopup.useQuery(undefined, {
    staleTime: 60 * 1000,
  });

  const [dismissed, setDismissed] = useState(false);

  const message = popup?.message?.trim() || "";

  const shouldShowPopup = Boolean(popup?.enabled && message) && !dismissed;

  if (!shouldShowPopup || location.startsWith("/archive")) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-md px-4">
      <div className="glass relative w-full max-w-xl rounded-3xl border border-white/10 p-7 text-center shadow-2xl animate-fade-in">
        <button
          type="button"
          onClick={() => setDismissed(true)}
          className="absolute right-4 top-4 rounded-full p-2 text-muted-foreground hover:bg-white/10 hover:text-foreground transition-colors"
          aria-label="Close site message"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full glass-red text-xs font-medium text-primary mb-5">
          <Zap className="w-3 h-3" />
          RTSG Notice
        </div>

        <h2 className="text-2xl font-bold text-foreground mb-4">
          Message from RTSG
        </h2>

        <p className="text-sm sm:text-base text-muted-foreground leading-relaxed whitespace-pre-wrap mb-6">
          {message}
        </p>

        <Button
          onClick={() => setDismissed(true)}
          className="rounded-xl px-6 bg-primary hover:bg-primary/90 text-primary-foreground"
        >
          Continue
        </Button>
      </div>
    </div>
  );
}

function App() {
  const [location] = useLocation();
  useLayoutEffect(() => {
    if ((location === "/" || location === "/about" || location === "/resources" || location === "/library" || location.startsWith("/archive")) && !window.location.hash) {
      window.scrollTo({ top: 0, behavior: "instant" });
    }
  }, [location]);
  if (ARCHIVE_UNDER_CONSTRUCTION && (location === "/archive" || location.startsWith("/archive/"))) {
    return <ArchiveLocked />;
  }

  return (
    <ErrorBoundary>
      <ThemeProvider defaultTheme="dark">
        <TooltipProvider>
          <Toaster />
          <SiteWidePopup />
          <Layout>
            <Suspense fallback={<RouteFallback />}>
              <AppRouter />
            </Suspense>
          </Layout>
        </TooltipProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
