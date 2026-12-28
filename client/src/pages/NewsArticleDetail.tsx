import { trpc } from "@/lib/trpc";
import NewsArticleView from "@/components/NewsArticleView";
import { createNewsArticlePath } from "@shared/newsSlugs";
import { useEffect, useRef } from "react";
import { MessageSquare } from "lucide-react";
import NewsDiscussion from "@/components/NewsDiscussion";
import NewsShare from "@/components/NewsShare";
import { Link, useLocation, useRoute } from "wouter";

function isNewsSubdomain() {
  if (typeof window === "undefined") return false;
  return window.location.hostname === "news.rtsg.org";
}

export default function NewsArticleDetail() {
  const [, paramsFromNewsSlugPath] = useRoute("/news/articles/:id/:slug");
  const [, paramsFromNewsPath] = useRoute("/news/articles/:id");
  const [, paramsFromSubdomainSlugPath] = useRoute("/articles/:id/:slug");
  const [, paramsFromSubdomainPath] = useRoute("/articles/:id");
  const [location, navigate] = useLocation();
  const articleId = Number(
    paramsFromNewsSlugPath?.id ??
      paramsFromNewsPath?.id ??
      paramsFromSubdomainSlugPath?.id ??
      paramsFromSubdomainPath?.id
  );
  const newsHomeHref = isNewsSubdomain() ? "/" : "/news";

  const { data: article, isLoading } = trpc.news.getById.useQuery(
    { id: articleId },
    { enabled: Number.isFinite(articleId) && articleId > 0 }
  );

  const recordView = trpc.news.recordView.useMutation();
  const lastViewed = useRef<number | null>(null);
  useEffect(() => {
    if (!article || article.id !== articleId || lastViewed.current === articleId) return;
    lastViewed.current = articleId;
    recordView.mutate({ id: articleId });
  }, [article?.id, articleId]);

  useEffect(() => {
    if (!article?.id || !article.title) return;

    const canonicalPath = createNewsArticlePath(article, {
      subdomain: isNewsSubdomain(),
    });
    const currentPath = location.split("?")[0].replace(/\/+$/, "");

    if (currentPath !== canonicalPath) {
      window.history.replaceState(window.history.state, "", canonicalPath + window.location.hash);
    }
  }, [article?.id, article?.title, location]);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#050506] px-4 py-12 text-[#f6f1ea]">
        <div className="mx-auto max-w-4xl animate-pulse">
          <div className="mb-5 h-6 w-32 bg-[#3b0b16]" />
          <div className="mb-4 h-16 w-4/5 bg-[#3b0b16]" />
          <div className="h-96 w-full bg-[#12080b]" />
        </div>
      </div>
    );
  }

  if (!article) {
    return (
      <div className="min-h-screen bg-[#050506] px-4 py-12 text-center text-[#f6f1ea]">
        <h1 className="font-serif text-4xl font-black">
          News article not found
        </h1>
        <Link href={newsHomeHref}>
          <span className="mt-6 inline-block border border-[#3b0b16] px-4 py-2 text-sm font-black uppercase tracking-[0.12em] text-[#f6f1ea] hover:bg-[#8f1024]">
            Back to RTSG News
          </span>
        </Link>
      </div>
    );
  }

  return (
    <NewsArticleView article={article} backHref={newsHomeHref} onBack={() => navigate(newsHomeHref)}
      actions={<div className="news-article-actions">
        <a href="#news-comments" className="news-share-trigger"><MessageSquare size={16} /> {article.commentCount == null ? "Comments" : `${article.commentCount.toLocaleString()} ${article.commentCount === 1 ? "comment" : "comments"}`}</a>
        <NewsShare article={article} />
      </div>}
      discussion={<NewsDiscussion key={article.id} articleId={article.id} commentCount={article.commentCount} returnPath={createNewsArticlePath(article, { subdomain: isNewsSubdomain() })} />}
    />
  );
}
