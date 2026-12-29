import { trpc } from "@/lib/trpc";
import { UNAUTHED_ERR_MSG } from "@shared/const";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { httpBatchLink, httpLink, splitLink, TRPCClientError } from "@trpc/client";
import { getQueryKey } from "@trpc/react-query";
import type { NewsCategory } from "@shared/newsCategories";
import { ABOUT_EDITORIAL_SLUG } from "@shared/aboutIntro";
import { createRoot } from "react-dom/client";
import superjson from "superjson";
import App from "./App";
import { getLoginUrl } from "./const";
import "./index.css";
import "./pages/editorial.css";

const queryClient = new QueryClient();
// Remove bearer credentials and cached personal data from earlier releases.
try {
  for (const key of ["admin_token", "admin_username", "manus-runtime-user-info"]) localStorage.removeItem(key);
} catch { /* Storage may be unavailable. */ }

const seed = (key: readonly unknown[], value: unknown) => {
  queryClient.setQueryDefaults(key, { staleTime: 60_000 });
  queryClient.setQueryData(key, value);
};

// Initial HTML for public editorial pages includes the same maintenance
// setting and About copy used by React; no anonymous auth data is seeded.
const publicBootstrap = document.getElementById("rtsg-public-bootstrap");
if (publicBootstrap?.textContent) {
  try {
    const data = superjson.parse<{
      constructionMode: boolean;
      aboutIntro?: { title: string; content: string | null } | null;
    }>(publicBootstrap.textContent);
    if (typeof data.constructionMode === "boolean") {
      seed(getQueryKey(trpc.settings.getConstructionMode, undefined, "query"), {
        isUnderConstruction: data.constructionMode,
      });
    }
    if (data.aboutIntro !== undefined) {
      seed(getQueryKey(trpc.pages.getBySlug, { slug: ABOUT_EDITORIAL_SLUG }, "query"), data.aboutIntro);
    }
  } catch (error) {
    console.warn("Unable to read initial public content", error);
  }
}

// A public news response includes exactly the data needed to render it again
// after React takes over. This also works when crawlers cannot fetch /api/.
const bootstrap = document.getElementById("rtsg-news-bootstrap");
if (bootstrap?.textContent) {
  type NewsBootstrap =
    | { kind: "article"; id: number; article: unknown }
    | {
        kind: "listing";
        category?: NewsCategory;
        articles: unknown[];
        featured?: unknown;
        breaking?: unknown;
      };
  try {
    const data = superjson.parse<NewsBootstrap>(bootstrap.textContent);
    if (data.kind === "article") {
      seed(
        getQueryKey(trpc.news.getById, { id: data.id }, "query"),
        data.article
      );
    } else if (data.kind === "listing") {
      seed(
        getQueryKey(
          trpc.news.list,
          data.category ? { limit: 30, category: data.category } : { limit: 9 },
          "query"
        ),
        data.articles
      );
      if (!data.category) {
        seed(getQueryKey(trpc.news.getFeatured, undefined, "query"), data.featured ?? null);
        if ("breaking" in data) seed(getQueryKey(trpc.news.getBreaking, undefined, "query"), data.breaking ?? null);
      }
    }
  } catch (error) {
    console.warn("Unable to read initial news content", error);
  }
}

const redirectToLoginIfUnauthorized = (error: unknown) => {
  if (!(error instanceof TRPCClientError)) return;
  if (typeof window === "undefined") return;

  const isUnauthorized = error.message === UNAUTHED_ERR_MSG;

  if (!isUnauthorized) return;

  window.location.href = getLoginUrl();
};

queryClient.getQueryCache().subscribe(event => {
  if (event.type === "updated" && event.action.type === "error") {
    const error = event.query.state.error;
    redirectToLoginIfUnauthorized(error);
    console.error("[API Query Error]", error);
  }
});

queryClient.getMutationCache().subscribe(event => {
  if (event.type === "updated" && event.action.type === "error") {
    const error = event.mutation.state.error;
    redirectToLoginIfUnauthorized(error);
    console.error("[API Mutation Error]", error);
  }
});

const rpcOptions = {
  url: "/api/trpc",
  transformer: superjson,
  fetch: (input: RequestInfo | URL, init?: RequestInit) =>
    globalThis.fetch(input, { ...init, credentials: "include", cache: "no-store" }),
};
const trpcClient = trpc.createClient({
  links: [
    splitLink({
      condition: op => ["youtube.getLatestVideo", "substack.getLatestPost", "upload.image", "users.uploadAvatar", "pdfResources.create", "auth.login", "adminAuth.login", "auth.logout", "adminAuth.logout", "auth.me", "adminAuth.verify"].includes(op.path),
      true: httpLink(rpcOptions),
      false: httpBatchLink({ ...rpcOptions, maxItems: 30 }),
    }),
  ],
});

createRoot(document.getElementById("root")!).render(
  <trpc.Provider client={trpcClient} queryClient={queryClient}>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </trpc.Provider>
);
