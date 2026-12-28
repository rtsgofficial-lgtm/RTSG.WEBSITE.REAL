import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { TurnstileWidget, type TurnstileWidgetHandle } from "@/components/TurnstileWidget";
import { NEWS_COMMENT_EMAIL_KEY } from "@shared/newsDiscussion";
import { MessageSquare, ArrowRight, Send, Trash2, ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import "./newsDiscussion.css";

export default function NewsDiscussion({ articleId, commentCount, returnPath }: {
  articleId: number;
  commentCount: number | null | undefined;
  returnPath: string;
}) {
  const { user, loading } = useAuth();
  const utils = trpc.useUtils();
  const [offset, setOffset] = useState(0);
  const [content, setContent] = useState("");
  const [email, setEmail] = useState("");
  const [token, setToken] = useState("");
  const turnstile = useRef<TurnstileWidgetHandle>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const comments = trpc.news.comments.list.useQuery({ articleId, offset }, { retry: false });

  useEffect(() => {
    if (window.location.hash === "#news-comments") {
      sectionRef.current?.scrollIntoView({ block: "start" });
    }
  }, [articleId]);

  const refresh = async () => {
    await Promise.all([
      utils.news.comments.list.invalidate({ articleId }),
      utils.news.getById.invalidate({ id: articleId }),
      utils.news.list.invalidate(),
      utils.news.getFeatured.invalidate(),
      utils.news.getBreaking.invalidate(),
      utils.news.adminList.invalidate(),
    ]);
  };
  const addComment = trpc.news.comments.create.useMutation({
    onSuccess: async () => {
      setContent("");
      setOffset(0);
      setToken("");
      turnstile.current?.reset();
      await refresh();
      toast.success("Comment posted");
    },
    onError: error => {
      setToken("");
      turnstile.current?.reset();
      toast.error(error.message);
    },
  });
  const deleteComment = trpc.news.comments.delete.useMutation({
    onSuccess: async () => {
      setOffset(0);
      await refresh();
      toast.success("Comment deleted");
    },
    onError: error => toast.error(error.message),
  });

  const loginHref = (mode: "register" | "login") =>
    `/login?mode=${mode}&next=${encodeURIComponent(returnPath + "#news-comments")}`;
  const handleSignup = (event: React.FormEvent) => {
    event.preventDefault();
    try { sessionStorage.setItem(NEWS_COMMENT_EMAIL_KEY, email.trim()); } catch { /* Signup still works without storage. */ }
    window.location.assign(loginHref("register"));
  };

  return (
    <section id="news-comments" ref={sectionRef} className="news-discussion" aria-labelledby="news-discussion-title">
      <div className="news-discussion-heading">
        <div className="news-discussion-label"><MessageSquare size={15} aria-hidden="true" /> Reader discussion</div>
        <h2 id="news-discussion-title">Comments {commentCount != null && <span>{commentCount.toLocaleString()}</span>}</h2>
        <p>Join the conversation with your RTSG account.</p>
      </div>

      {comments.isError ? (
        <div className="news-discussion-empty" role="status">
          Discussion is temporarily unavailable. <button type="button" onClick={() => comments.refetch()}>Try again</button>
        </div>
      ) : <>
        <div className="news-discussion-compose">
          {loading ? <p role="status">Checking your account…</p> : user ? (
            user.isMuted ? <p role="status">Your account is muted and cannot post comments.</p> :
              <form onSubmit={event => {
                event.preventDefault();
                if (content.trim() && token && !addComment.isPending) addComment.mutate({ articleId, content: content.trim(), turnstileToken: token });
              }}>
                <label htmlFor="news-comment-body">Add a comment <span>Posting as {user.name || "RTSG reader"}</span></label>
                <textarea id="news-comment-body" placeholder="Share your thoughts…" value={content} onChange={event => setContent(event.target.value)} rows={4} maxLength={3000} required />
                <div className="news-discussion-compose-meta"><span>{content.length.toLocaleString()} / 3,000</span></div>
                <div className="news-discussion-compose-actions">
                  <TurnstileWidget ref={turnstile} action="comment_create" onTokenChange={setToken} />
                  <button className="news-discussion-primary" type="submit" disabled={!content.trim() || !token || addComment.isPending}><Send size={16} /> {addComment.isPending ? "Posting…" : "Post comment"}</button>
                </div>
              </form>
          ) : (
            <form onSubmit={handleSignup}>
              <h3>Join the discussion</h3>
              <p>Enter your email to create an RTSG account and start commenting.</p>
              <label htmlFor="news-comment-email" className="sr-only">Email address</label>
              <div className="news-discussion-signup">
                <input id="news-comment-email" type="email" autoComplete="email" placeholder="Your email address" maxLength={320} required value={email} onChange={event => setEmail(event.target.value)} />
                <button className="news-discussion-primary" type="submit">Continue to sign up <ArrowRight size={16} /></button>
              </div>
              <a className="news-discussion-login" href={loginHref("login")} onClick={() => {
                try { if (email.trim()) sessionStorage.setItem(NEWS_COMMENT_EMAIL_KEY, email.trim()); } catch { /* Optional prefill. */ }
              }}>Already have an account? Sign in</a>
            </form>
          )}
        </div>

        <div className="news-discussion-list">
          <div className="news-discussion-list-heading"><h3>Conversation</h3><span>Newest first</span></div>
          {comments.isLoading ? <p className="news-discussion-empty" role="status">Loading comments…</p> :
            !comments.data?.items.length ? <p className="news-discussion-empty">No comments yet. Be the first to share your thoughts.</p> :
              comments.data.items.map(comment => {
                const displayName = comment.authorName?.trim() || "RTSG reader";
                const canDelete = user?.id === comment.authorId || user?.role === "admin" || user?.role === "moderator";
                const date = new Date(comment.createdAt);
                return <article key={comment.id} className="news-discussion-comment">
                  <div className="news-discussion-avatar" aria-hidden="true">{displayName.slice(0, 1).toUpperCase()}</div>
                  <div className="news-discussion-comment-content">
                    <div className="news-discussion-comment-meta">
                      <strong>{displayName}</strong>
                      {(comment.authorRole === "admin" || comment.authorRole === "moderator") && <span className="news-discussion-role">{comment.authorRole === "admin" ? "Admin" : "Moderator"}</span>}
                      <time dateTime={date.toISOString()}>{date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}</time>
                    </div>
                    <p>{comment.content}</p>
                  </div>
                  {canDelete && <button type="button" className="news-discussion-delete" aria-label={`Delete comment by ${displayName}`} title="Delete comment" disabled={deleteComment.isPending} onClick={() => {
                    if (window.confirm("Delete this comment?")) deleteComment.mutate({ id: comment.id });
                  }}><Trash2 size={16} /></button>}
                </article>;
              })}
          {(offset > 0 || comments.data?.nextOffset != null) && <nav className="news-discussion-pagination" aria-label="Comment pages">
            <button type="button" onClick={() => setOffset(Math.max(0, offset - 50))} disabled={offset === 0}><ChevronLeft size={16} /> Previous</button>
            <span>Page {Math.floor(offset / 50) + 1}</span>
            <button type="button" onClick={() => setOffset(comments.data!.nextOffset!)} disabled={comments.data?.nextOffset == null}>Next <ChevronRight size={16} /></button>
          </nav>}
        </div>
      </>}
    </section>
  );
}
