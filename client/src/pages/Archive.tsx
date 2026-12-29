import { useEffect, useRef, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { Streamdown } from "streamdown";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import {
  Archive as ArchiveIcon, ArrowLeft, ArrowRight, ChevronDown, ChevronRight, Check,
  Copy, Download, ExternalLink, FileText, Folder, FolderOpen, LayoutGrid,
  Link2, LockKeyhole, LogOut, Monitor, Pencil, Pin, Plus, Search, SlidersHorizontal,
  UserRound, X,
} from "lucide-react";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "../../../server/routers";
import "./archive.css";

type Entry =
  inferRouterOutputs<AppRouter>["archive"]["entries"]["items"][number];
type Directory = inferRouterOutputs<AppRouter>["archive"]["directories"][number];

// Existing seed names are Discord-style slugs. Present friendly labels without
// changing any stored directory names, identifiers, links or search scopes.
const directoryAliases: Record<string, string> = {
  "russia-tzarist": "Tsarist Russia",
  "russia-soviet": "Soviet Russia",
  "russia-modern": "Modern Russia",
  "communist-yugo": "Communist Yugoslavia",
  "communist-albania": "Communist Albania",
  "china-communist": "Communist China",
  "china-other": "Other Chinese history",
  "korea-north": "North Korea",
  "korea-south": "South Korea",
  "subcontinent-pk-bd-in": "Indian subcontinent (Pakistan, Bangladesh, India)",
  "saudi-arabia-gcc": "Saudi Arabia & GCC",
  "azerbaijan-armenia": "Azerbaijan & Armenia",
  "israel-palestine": "Israel & Palestine",
  "ethiopia-eritrea": "Ethiopia & Eritrea",
  "technology-ai": "Technology & AI",
  "news-feed-sources": "News feed sources",
  "useful-sites-blogs": "Useful sites & blogs",
  "labortime": "Labor time",
  "covid-19": "COVID-19",
  "european-union": "European Union",
  "trump-second-term": "Trump’s second term",
  "lend-lease": "Lend-Lease",
  "smo": "SMO", "wlf": "WLF", "mrp": "MRP", "ngos": "NGOs",
  "other-misc": "Other / miscellaneous",
};
function directoryLabel(directory: Directory | undefined, fallback = "") {
  if (!directory) return fallback;
  if (!directory.parentId || directory.name !== directory.id) return directory.name;
  return directoryAliases[directory.id] || directory.name.split("-").map(word =>
    word.charAt(0).toUpperCase() + word.slice(1)
  ).join(" ");
}
function sourceDate(date: Date | string) {
  return new Date(date).toLocaleDateString(undefined, {
    day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
  });
}
function sourceHost(url: string) {
  try { return new URL(url).hostname.replace(/^www\./, ""); }
  catch { return "Original source"; }
}

function EntryBody({ body, full }: { body: string; full: boolean }) {
  const [expanded, setExpanded] = useState(false);
  if (!body.trim()) return null;
  // Keep short notes intact. Long records open in place, and a permalink
  // displays the complete record immediately.
  const lines = body.split("\n");
  const lineLimit = lines.length > 12 ? lines.slice(0, 12).join("\n").length : body.length;
  const limit = Math.min(1400, lineLimit);
  const long = body.length > limit + 30;
  const preview = body.slice(0, limit);
  const boundary = Math.max(preview.lastIndexOf("\n\n"), preview.lastIndexOf("\n"));
  const cut = boundary > 250 ? boundary : preview.lastIndexOf(" ") > 250 ? preview.lastIndexOf(" ") : limit;
  const clipped = long && !full && !expanded;
  return (
    <div className="archive-entry-body">
      <div className="archive-markdown">
        <Markdown text={clipped ? body.slice(0, cut).trimEnd().replace(/[.…]+$/, "") + "…" : body} />
      </div>
      {long && !full && (
        <button type="button" className="archive-read-more" aria-expanded={expanded} onClick={() => setExpanded(v => !v)}>
          {expanded ? "Show less" : "Read full text"} <ChevronDown size={15} className={expanded ? "is-expanded" : ""} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

function RequestCopyButton({ entryId, requestedUntil }: { entryId: number; requestedUntil: number | null }) {
  const [open, setOpen] = useState(false);
  const [locallyRequestedUntil, setLocallyRequestedUntil] = useState(0);
  const [now, setNow] = useState(Date.now);
  const utils = trpc.useUtils();
  const until = Math.max(requestedUntil || 0, locallyRequestedUntil);
  const alreadyRequested = until > now;
  useEffect(() => {
    setNow(Date.now());
    if (until <= Date.now()) return;
    const timer = window.setTimeout(() => {
      setNow(Date.now());
    }, until - Date.now() + 100);
    const syncTime = () => setNow(Date.now());
    window.addEventListener("focus", syncTime);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", syncTime);
    };
  }, [until]);
  const request = trpc.archive.requestCopy.useMutation({
    onSuccess: result => {
      setLocallyRequestedUntil(result.requestedUntil);
      setNow(Date.now());
      setOpen(true);
      void utils.archive.entries.invalidate();
    },
    onError: e => toast.error(e.message || "Unable to send copy request"),
  });
  return (
    <Dialog open={open} onOpenChange={next => { if (!next) setOpen(false); }}>
      <DialogTrigger asChild>
        <button
          type="button"
          className={`archive-request-copy${alreadyRequested ? " is-requested" : ""}`}
          disabled={request.isPending || alreadyRequested}
          title={alreadyRequested ? "Copy already requested today" : undefined}
          onClick={() => request.mutate({ entryId })}
        >
          {alreadyRequested ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
          {request.isPending ? "Sending…" : alreadyRequested ? "Requested" : "Request Copy"}
        </button>
      </DialogTrigger>
      <DialogContent className="archive-request-dialog" showCloseButton={false}>
        <DialogTitle>message sent</DialogTitle>
        <DialogDescription>
          Your copy request is in the archive administrator's queue.
        </DialogDescription>
        <button type="button" className="archive-request-dismiss" onClick={() => setOpen(false)}>
          Close
        </button>
      </DialogContent>
    </Dialog>
  );
}
const bootText = `Connecting to the archive…\nLoading research index…\nVerifying access…`;
function Markdown({ text }: { text: string }) {
  return (
    <Streamdown
      skipHtml
      rehypePlugins={[]}
      controls={false}
      parseIncompleteMarkdown={false}
      allowedElements={[
        "p",
        "a",
        "strong",
        "em",
        "del",
        "blockquote",
        "pre",
        "code",
        "ul",
        "ol",
        "li",
        "hr",
        "br",
        "h1",
        "h2",
        "h3",
        "h4",
        "table",
        "thead",
        "tbody",
        "tr",
        "th",
        "td",
      ]}
      components={{
        a: ({ href, children }) =>
          /^https?:\/\//i.test(href || "") ? (
            <a href={href} target="_blank" rel="noopener noreferrer">
              {children}
            </a>
          ) : (
            <span>{children}</span>
          ),
      }}
    >
      {text}
    </Streamdown>
  );
}
function Highlight({ text, query }: { text: string; query: string }) {
  const terms = query.replace(/"/g, "").split(/\s+/).filter(Boolean);
  if (!terms.length) return <>{text}</>;
  const escaped = terms.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const chunks = text.split(new RegExp(`(${escaped.join("|")})`, "gi"));
  return (
    <>
      {chunks.map((chunk, i) =>
        terms.some(t => t.toLowerCase() === chunk.toLowerCase()) ? (
          <mark key={i}>{chunk}</mark>
        ) : (
          chunk
        )
      )}
    </>
  );
}
function Boot({ onDone }: { onDone: () => void }) {
  const [characters, setCharacters] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      onDone();
      return;
    }
    const start = Date.now();
    const timer = window.setInterval(() => {
      const elapsed = Date.now() - start;
      setCharacters(Math.floor((bootText.length * elapsed) / 1100));
      if (elapsed >= 1200) onDone();
    }, 40);
    return () => clearInterval(timer);
  }, [onDone]);
  return (
    <div className="archive-boot">
      <span className="archive-wordmark">RTSG</span>
      <h1>Sources Archive</h1>
      <pre aria-hidden="true">
        {bootText.slice(0, characters)}
        <span className="archive-cursor">█</span>
      </pre>
      <p role="status" className="sr-only">
        Connecting to the research archive
      </p>
      <button onClick={onDone}>Skip <ArrowRight size={15} aria-hidden="true" /></button>
    </div>
  );
}
function Composer({
  directoryId,
  initial,
  onDone,
}: {
  directoryId: string;
  initial?: Entry;
  onDone: () => void;
}) {
  const [body, setBody] = useState(initial?.body || "");
  const [title, setTitle] = useState(initial?.title || "");
  const [sourceAuthor, setAuthor] = useState(initial?.sourceAuthor || "");
  const [publicationDate, setDate] = useState(initial?.publicationDate || "");
  const [sourceUrl, setUrl] = useState(initial?.sourceUrl || "");
  const [description, setDescription] = useState(initial?.description || "");
  const [language, setLanguage] = useState(initial?.language || "");
  const [tags, setTags] = useState(initial?.tags.join(", ") || "");
  const [files, setFiles] = useState<{ id: string; filename: string }[]>(
    initial?.attachments || []
  );
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [preview, setPreview] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const utils = trpc.useUtils();
  const save = trpc.archive.saveEntry.useMutation({
    onSuccess: () => {
      utils.archive.entries.invalidate();
      onDone();
      toast.success("Source saved");
    },
    onError: e => toast.error(e.message),
  });
  const submit = () => {
    if (!uploading && !save.isPending && (body.trim() || files.length))
      save.mutate({
        id: initial?.id,
        directoryId,
        title,
        body,
        sourceAuthor,
        publicationDate,
        sourceUrl,
        description,
        language,
        tags: tags
          .split(",")
          .map(t => t.trim())
          .filter(Boolean),
        attachmentIds: files.map(f => f.id),
      });
  };
  async function upload(selected: File[]) {
    if (uploading || !selected.length) return;
    if (selected.length + files.length > 10) {
      toast.error("Up to 10 attachments per entry");
      return;
    }
    setUploading(true);
    try {
      for (const file of selected) {
        setProgress(0);
        const result = await new Promise<{ id: string; filename: string }>(
          (resolve, reject) => {
            const xhr = new XMLHttpRequest();
            xhr.open("POST", "/api/archive/upload");
            xhr.setRequestHeader("Content-Type", "application/octet-stream");
            xhr.setRequestHeader("X-Filename", encodeURIComponent(file.name));
            xhr.upload.onprogress = e => {
              if (e.lengthComputable)
                setProgress(Math.round((e.loaded * 100) / e.total));
            };
            xhr.onload = () => {
              try {
                const result = JSON.parse(xhr.responseText);
                if (xhr.status >= 200 && xhr.status < 300) resolve(result);
                else reject(new Error(result.error || "Upload failed"));
              } catch {
                reject(
                  new Error("Upload failed; check file size and try again")
                );
              }
            };
            xhr.onerror = () =>
              reject(
                new Error("Upload interrupted. Select the file to retry.")
              );
            xhr.timeout = 120000;
            xhr.ontimeout = () =>
              reject(new Error("Upload timed out. Select the file to retry."));
            xhr.send(file);
          }
        );
        setFiles(files => [...files, result]);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setUploading(false);
      if (input.current) input.current.value = "";
    }
  }
  return (
    <section
      className="archive-composer"
      aria-label="Archive entry composer"
      onDragOver={e => e.preventDefault()}
      onDrop={e => {
        e.preventDefault();
        upload(Array.from(e.dataTransfer.files));
      }}
    >
      <div className="archive-row">
        <h2>{initial ? "Edit source" : "Add source"}</h2>
        <button onClick={onDone} disabled={uploading || save.isPending}>
          <X size={16} aria-hidden="true" /> Close
        </button>
      </div>
      <label className="archive-title-field">Document title
        <input value={title} onChange={e => setTitle(e.target.value)} maxLength={300} placeholder="Source title" />
      </label>
      <textarea
        aria-label="Source text or notes"
        placeholder="Write a note or paste source text. Markdown supported."
        value={body}
        maxLength={60000}
        onChange={e => setBody(e.target.value)}
        onPaste={e => {
          const pasted = Array.from(e.clipboardData.files);
          if (pasted.length) {
            e.preventDefault();
            upload(pasted);
          }
        }}
        onKeyDown={e => {
          if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
            e.preventDefault();
            submit();
          }
        }}
      />
      <details open={!!initial}>
        <summary>Source details</summary>
        <div className="archive-metadata">
          <label>
            Author / institution
            <input
              value={sourceAuthor}
              onChange={e => setAuthor(e.target.value)}
              maxLength={300}
            />
          </label>
          <label>
            Publication date
            <input
              value={publicationDate}
              onChange={e => setDate(e.target.value)}
              placeholder="YYYY-MM-DD or historical date"
              maxLength={40}
            />
          </label>
          <label>
            Source URL
            <input
              type="url"
              value={sourceUrl}
              onChange={e => setUrl(e.target.value)}
            />
          </label>
          <label>
            Language
            <input
              value={language}
              onChange={e => setLanguage(e.target.value)}
              maxLength={80}
            />
          </label>
          <label>
            Tags (comma separated)
            <input value={tags} onChange={e => setTags(e.target.value)} />
          </label>
          <label className="archive-wide">
            Description
            <textarea
              value={description}
              onChange={e => setDescription(e.target.value)}
              maxLength={10000}
            />
          </label>
        </div>
      </details>
      {files.map(f => (
        <p key={f.id} className="archive-file">
          <span><FileText size={17} aria-hidden="true" /> {f.filename}</span>
          <button
            disabled={uploading}
            onClick={() => setFiles(files.filter(x => x.id !== f.id))}
          >
            Remove
          </button>
        </p>
      ))}
      {uploading && (
        <p role="status">
          Uploading {progress}% <progress value={progress} max={100} />
        </p>
      )}
      <input
        ref={input}
        className="sr-only"
        type="file"
        multiple
        accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.md,.csv,.docx,.doc,.xlsx,.xls"
        onChange={e => upload(Array.from(e.target.files || []))}
      />
      <div className="archive-row archive-wrap">
        <div>
          <button
            disabled={uploading || files.length >= 10}
            onClick={() => input.current?.click()}
          >
            <Plus size={16} aria-hidden="true" /> Attach file
          </button>{" "}
          <button onClick={() => setPreview(!preview)}>
            {preview ? "Hide preview" : "Preview Markdown"}
          </button>
        </div>
        <button
          className="archive-primary-command"
          disabled={
            uploading || save.isPending || (!body.trim() && !files.length)
          }
          onClick={submit}
        >
          {save.isPending ? "Saving…" : "Save source"}
        </button>
      </div>
      {preview && (
        <div className="archive-markdown">
          <Markdown text={body} />
        </div>
      )}
    </section>
  );
}
export default function Archive() {
  const { user } = useAuth();
  const [, navigate] = useLocation();
  const search = useSearch();
  const params = new URLSearchParams(search);
  const change = (values: Record<string, string | null>) => {
    const next = new URLSearchParams(search);
    next.delete("page");
    Object.entries(values).forEach(([k, v]) =>
      v ? next.set(k, v) : next.delete(k)
    );
    navigate(`/archive${next.size ? `?${next}` : ""}`);
  };
  const [booted, setBooted] = useState(
    () => sessionStorage.getItem("archive-booted") === "1"
  );
  const finishBoot = useRef(() => {
    sessionStorage.setItem("archive-booted", "1");
    setBooted(true);
  }).current;
  const [crt, setCrt] = useState(
    () => localStorage.getItem("archive-crt") === "on"
  );
  const [code, setCode] = useState("");
  const [showCode, setShowCode] = useState(false);
  const [command, setCommand] = useState("");
  const status = trpc.archive.status.useQuery(undefined, {
    retry: false,
    refetchInterval: 15000,
    refetchOnWindowFocus: true,
  });
  const utils = trpc.useUtils();
  const cleared = !!user && status.data?.userId === user.id && !!status.data.allowed;
  const directories = trpc.archive.directories.useQuery(undefined, {
    enabled: cleared,
    retry: false,
  });
  const [query, setQuery] = useState(params.get("q") || "");
  const searchRef = useRef<HTMLInputElement>(null);
  const [compose, setCompose] = useState(false);
  const [editing, setEditing] = useState<Entry>();
  const dirId = params.get("directory") || undefined;
  const categoryId = params.get("category") || undefined;
  const entryId = Number(params.get("entry")) || undefined;
  const page = Math.max(0, Number(params.get("page")) || 0);
  const sort =
    params.get("sort") === "oldest"
      ? "oldest"
      : params.get("q") && params.get("sort") !== "newest"
        ? "relevance"
        : "newest";
  const entries = trpc.archive.entries.useQuery(
    {
      directoryId: entryId ? undefined : dirId,
      categoryId: entryId ? undefined : categoryId,
      entryId,
      query: params.get("q") || "",
      tag: params.get("tag") || "",
      author: params.get("author") || "",
      fileType: params.get("type") || "",
      dateFrom: params.get("from") || undefined,
      dateTo: params.get("to") || undefined,
      sort,
      archived: params.get("archived") === "1",
      page,
    },
    { enabled: cleared, retry: false }
  );
  const redeem = trpc.archive.redeem.useMutation({
    onSuccess: () => {
      setCode("");
      status.refetch();
      toast.success("Authorization accepted");
    },
    onError: e => {
      setCode("");
      toast.error(e.message);
    },
  });
  const checkout = trpc.archive.checkout.useMutation({
    onSuccess: data => {
      window.location.assign(data.url);
    },
    onError: e => toast.error(e.message),
  });
  const portal = trpc.archive.portal.useMutation({
    onSuccess: data => {
      window.location.assign(data.url);
    },
    onError: e => toast.error(e.message),
  });
  const moderate = trpc.archive.moderate.useMutation({
    onSuccess: () => utils.archive.entries.invalidate(),
    onError: e => toast.error(e.message),
  });
  useEffect(() => {
    setQuery(new URLSearchParams(search).get("q") || "");
    setCompose(false);
    setEditing(undefined);
  }, [search]);
  useEffect(() => {
    const previousTitle = document.title;
    document.title = "RTSG | Restricted Research Archive";
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex, nofollow, noarchive";
    document.head.append(meta);
    const shortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => {
      document.title = previousTitle;
      meta.remove();
      window.removeEventListener("keydown", shortcut);
    };
  }, []);
  useEffect(() => {
    if (!cleared) {
      setCompose(false);
      setEditing(undefined);
      utils.archive.entries.reset();
      utils.archive.directories.reset();
    }
  }, [cleared]);
  useEffect(() => { status.refetch(); }, [user?.id]);
  const [directoryOpen, setDirectoryOpen] = useState(false);
  const [collapsedCategory, setCollapsedCategory] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filterReset, setFilterReset] = useState(0);
  const allDirs = directories.data || [];
  const categories = allDirs.filter(d => !d.parentId);
  const selectedDir = allDirs.find(d => d.id === dirId);
  const selectedCategory = selectedDir?.parentId || categoryId;
  const categoryName = directoryLabel(allDirs.find(d => d.id === selectedCategory));
  const directoryName = directoryLabel(selectedDir) || categoryName || "All sources";
  const filterCount = ["tag", "author", "type", "from", "to", "archived"].filter(key => !!params.get(key)).length;
  const resultCount = entries.data?.total;
  const fileTypeLabels: Record<string, string> = {
    "application/pdf": "PDF", "text/plain": "Text / Markdown", "text/csv": "CSV",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "Word (DOCX)",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "Excel (XLSX)",
    "image/png": "PNG", "image/jpeg": "JPEG",
  };
  const activeFilters = [
    ["tag", params.get("tag") && `Tag: ${params.get("tag")}`],
    ["author", params.get("author") && `Author: ${params.get("author")}`],
    ["type", params.get("type") && (fileTypeLabels[params.get("type")!] || params.get("type"))],
    ["from", params.get("from") && `From ${params.get("from")}`],
    ["to", params.get("to") && `Through ${params.get("to")}`],
    ["archived", params.get("archived") === "1" && "Archived only"],
  ] as const;
  const clearFilters = () => { setFilterReset(v => v + 1); change({ tag: null, author: null, type: null, from: null, to: null, archived: null, entry: null }); };
  function authOption(option: string) {
    const returnTo = encodeURIComponent(`/archive${search ? `?${search}` : ""}`);
    if (option === "01" || option === "1")
      navigate(`/login?next=${returnTo}`);
    if (option === "02" || option === "2")
      navigate(`/login?mode=register&next=${returnTo}`);
    if (option === "03" || option === "3")
      user ? checkout.mutate() : navigate(`/login?next=${returnTo}`);
    if ((option === "04" || option === "4") && status.data?.codeEnabled)
      setShowCode(true);
    if (option === "05" || option === "5") navigate("/resources");
    setCommand("");
  }
  return (
    <div className={`archive-shell ${crt ? "archive-crt" : ""}`}>
      <a className="archive-skip" href="#archive-main">
        Skip to archive content
      </a>
      {!booted ? (
        <Boot onDone={finishBoot} />
      ) : (
        <>
          <header className="archive-header">
            <div className="archive-header-brand">
              <a className="archive-wordmark" href="/" aria-label="RTSG home">RTSG</a>
              <span className="archive-brand-divider" aria-hidden="true" />
              <h1>Sources Archive</h1>
            </div>
            <nav className="archive-header-tools" aria-label="Archive controls">
              <span className={`archive-session-status${cleared ? " is-authorized" : ""}`}>
                <span className="archive-dot" aria-hidden="true" />
                {status.isLoading ? "Connecting…" : cleared ? status.data?.canManage ? "Staff access" : "Authorized" : "Restricted"}
              </span>
              {user && <button
                className="archive-header-action"
                disabled={portal.isPending}
                onClick={() => portal.mutate()}
              >
                <UserRound size={17} aria-hidden="true" /> <span>Billing</span>
              </button>}
              <button
                className="archive-header-action archive-display-toggle"
                title="Toggle terminal scanlines"
                aria-label="Toggle terminal scanlines"
                aria-pressed={crt}
                onClick={() => {
                  localStorage.setItem("archive-crt", crt ? "off" : "on");
                  setCrt(!crt);
                }}
              ><Monitor size={17} aria-hidden="true" /></button>
              <button
                className="archive-header-action"
                onClick={() => {
                  sessionStorage.removeItem("archive-booted");
                  navigate("/resources");
                }}
              ><LogOut size={17} aria-hidden="true" /> <span>Exit archive</span></button>
            </nav>
          </header>
          <main id="archive-main">
            {status.isLoading ? (
              <p className="archive-notice" role="status">
                Verifying access…
              </p>
            ) : status.error ? (
              <div className="archive-notice" role="alert">
                Archive unavailable: {status.error.message}{" "}
                <button onClick={() => status.refetch()}>Retry</button>
              </div>
            ) : !cleared ? (
              <div className="archive-gate">
                <section className="archive-gate-intro">
                  <LockKeyhole size={36} strokeWidth={1.4} aria-hidden="true" />
                  <h2>Access the research archive.</h2>
                  <p className="archive-muted">
                    Sign in to your RTSG account and subscribe or use an authorization code to browse the collection.
                  </p>
                </section>
                <section className="archive-gate-controls" aria-label="Archive access options">
                  <h3>{user ? "Choose an access method" : "Get access"}</h3>
                  {user && <p className="archive-muted">Signed in as {user.name || user.email || `account #${user.id}`}</p>}
                  <div className="archive-options">
                    {!user && (
                      <>
                        <button className="archive-primary-command" onClick={() => authOption("01")}>Sign in <ArrowRight size={17} aria-hidden="true" /></button>
                        <button onClick={() => authOption("02")}>Create an account <ArrowRight size={17} aria-hidden="true" /></button>
                      </>
                    )}
                    <button disabled={checkout.isPending} onClick={() => authOption("03")}>
                      <span>{checkout.isPending ? "Opening checkout…" : "Subscribe to the archive"}<small>USD $5 per month · cancel anytime</small></span>
                      <ArrowRight size={17} aria-hidden="true" />
                    </button>
                    {status.data?.codeEnabled && (
                      <button onClick={() => setShowCode(v => !v)} aria-expanded={showCode}>
                        Use an access code <ChevronDown size={17} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  {params.get("payment") === "processing" && (
                    <p role="status" className="archive-notice-inline">
                      Payment confirmation pending. Access updates after verification.{" "}
                      <button onClick={() => status.refetch()}>Check access</button>
                    </p>
                  )}
                  {showCode && status.data?.codeEnabled && (
                    user ? (
                      <form className="archive-code-form" onSubmit={e => { e.preventDefault(); redeem.mutate({ code }); }}>
                        <label>Access code
                          <input type="password" autoComplete="off" value={code} onChange={e => setCode(e.target.value)} required maxLength={256} />
                        </label>
                        <button className="archive-primary-command" disabled={redeem.isPending}>
                          {redeem.isPending ? "Verifying…" : "Authorize access"}
                        </button>
                      </form>
                    ) : (
                      <p className="archive-notice-inline">Sign in before using your access code. <button onClick={() => authOption("01")}>Sign in</button></p>
                    )
                  )}
                  <details className="archive-terminal-options">
                    <summary>Terminal shortcuts</summary>
                    <form className="archive-command-input" onSubmit={e => { e.preventDefault(); authOption(command); }}>
                      <p className="archive-muted">1: Sign in · 2: Register · 3: Subscribe{status.data?.codeEnabled ? " · 4: Access code" : ""} · 5: Exit</p>
                      <label>Option <input value={command} onChange={e => setCommand(e.target.value)} inputMode="numeric" maxLength={2} aria-label="Terminal option number" /></label>
                      <button>Enter</button>
                    </form>
                  </details>
                </section>
              </div>
            ) : (
              <>
                <div className="archive-workspace">
                  <aside className="archive-sidebar">
                    <button className="archive-directory-toggle" aria-expanded={directoryOpen} aria-controls="archive-directory-panel" onClick={() => setDirectoryOpen(v => !v)}>
                      <Folder size={18} aria-hidden="true" />
                      <span>Browse directories<small>{directoryName}</small></span>
                      <ChevronDown size={18} className={directoryOpen ? "is-expanded" : ""} aria-hidden="true" />
                    </button>
                    <div className="archive-directory-panel" id="archive-directory-panel" data-open={directoryOpen}>
                      <h2>Browse</h2>
                      {directories.error ? (
                        <p className="archive-sidebar-error" role="alert">Couldn't load directories. <button onClick={() => directories.refetch()}>Retry</button></p>
                      ) : (
                        <nav aria-label="Archive directories">
                          <button className="archive-nav-all" aria-current={!selectedCategory && !entryId ? "page" : undefined} onClick={() => {
                            change({ category: null, directory: null, entry: null });
                            setCollapsedCategory(null);
                            setDirectoryOpen(false);
                            window.scrollTo(0, 0);
                          }}>
                            <LayoutGrid size={17} aria-hidden="true" /><span>All sources</span>
                          </button>
                          {categories.map(c => {
                            const active = selectedCategory === c.id;
                            const children = allDirs.filter(d => d.parentId === c.id);
                            const expanded = active && collapsedCategory !== c.id;
                            return (
                              <div className="archive-nav-group" key={c.id}>
                                <button className={`archive-category-button${active ? " is-selected" : ""}`} aria-current={active && !selectedDir ? "page" : undefined} aria-expanded={children.length ? expanded : undefined} onClick={() => {
                                  if (active && !selectedDir && !entryId && children.length) {
                                    setCollapsedCategory(expanded ? c.id : null);
                                    return;
                                  }
                                  setCollapsedCategory(null);
                                  change({ category: c.id, directory: null, entry: null });
                                  window.scrollTo(0, 0);
                                  if (!children.length) setDirectoryOpen(false);
                                }}>
                                  {expanded ? <FolderOpen size={17} aria-hidden="true" /> : <Folder size={17} aria-hidden="true" />}
                                  <span>{directoryLabel(c)}{c.archived && <small>Archived</small>}</span>
                                  {!!children.length && <ChevronRight size={14} className={expanded ? "is-expanded" : ""} aria-hidden="true" />}
                                </button>
                                {expanded && !!children.length && (
                                  <div className="archive-nav-children">
                                    {children.map(d => (
                                      <button key={d.id} aria-current={dirId === d.id ? "page" : undefined} onClick={() => {
                                        change({ directory: d.id, category: c.id, entry: null });
                                        setDirectoryOpen(false);
                                        window.scrollTo(0, 0);
                                      }}><span>{directoryLabel(d)}{d.archived && <small>Archived</small>}</span></button>
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </nav>
                      )}
                    </div>
                  </aside>
                  <section className="archive-feed">
                    <div className="archive-feed-heading">
                      <div>
                        {selectedDir && categoryName && !entryId && <p className="archive-breadcrumb">{categoryName} <ChevronRight size={13} aria-hidden="true" /></p>}
                        <h2>{entryId ? `Source #${entryId}` : directoryName}</h2>
                        {entryId && <button className="archive-back-link" onClick={() => change({ entry: null, archived: null })}><ArrowLeft size={15} aria-hidden="true" /> Browse sources</button>}
                      </div>
                      {status.data?.canManage && selectedDir?.parentId && !selectedDir.archived && !entryId && (
                        <button className="archive-primary-command" onClick={() => { setEditing(undefined); setCompose(!compose); }}>
                          <Plus size={17} aria-hidden="true" /> Add source
                        </button>
                      )}
                    </div>
                    <form className="archive-search" role="search" onSubmit={e => {
                      e.preventDefault();
                      change({ q: query.trim() || null, sort: query.trim() ? "relevance" : "newest", entry: null });
                    }}>
                      <Search size={20} aria-hidden="true" />
                      <input ref={searchRef} aria-label="Search sources" value={query} onChange={e => setQuery(e.target.value)} placeholder={directoryName === "All sources" ? 'Search all sources…' : `Search ${directoryName}…`} maxLength={300} />
                      {query && <button type="button" className="archive-search-clear" aria-label="Clear search" onClick={() => { setQuery(""); if (params.get("q")) change({ q: null, entry: null, sort: "newest" }); searchRef.current?.focus(); }}><X size={17} aria-hidden="true" /></button>}
                      <kbd>Ctrl / ⌘ K</kbd>
                      <button className="archive-primary-command" type="submit">Search</button>
                    </form>
                    <div className="archive-result-toolbar">
                      <p className="archive-results-count" role="status">
                        {entries.isLoading ? "Finding sources…" : resultCount != null ? `${resultCount.toLocaleString()} ${resultCount === 1 ? "source" : "sources"}` : "Sources"}
                        {params.get("q") && <span> · Matching “{params.get("q")}”</span>}
                      </p>
                      <div className="archive-toolbar-controls">
                        <button className="archive-filter-toggle" aria-expanded={filtersOpen} aria-controls="archive-filters" onClick={() => setFiltersOpen(v => !v)}>
                          <SlidersHorizontal size={16} aria-hidden="true" /> Filters {filterCount > 0 && <span className="archive-filter-count">{filterCount}</span>}
                        </button>
                        <select aria-label="Sort sources" value={sort} onChange={e => change({ sort: e.target.value, entry: null })}>
                          <option value="newest">Newest first</option>
                          <option value="oldest">Oldest first</option>
                          {params.get("q") && <option value="relevance">Relevance</option>}
                        </select>
                      </div>
                    </div>
                    {filterCount > 0 && !filtersOpen && (
                      <div className="archive-active-filters" aria-label="Active filters">
                        {activeFilters.map(([key, label]) => label && (
                          <button key={key} className="archive-filter-chip" title={`Remove ${label} filter`} onClick={() => change({ [key]: null, entry: null })}>{label}<X size={13} aria-hidden="true" /></button>
                        ))}
                        <button className="archive-clear-filters" onClick={clearFilters}>Clear all</button>
                      </div>
                    )}
                    <div id="archive-filters" className="archive-filters" hidden={!filtersOpen}>
                      <form className="archive-metadata" key={`${search}-${filterReset}`}
                        onSubmit={e => {
                          e.preventDefault();
                          const data = new FormData(e.currentTarget);
                          const value = (key: string) => String(data.get(key) || "").trim() || null;
                          change({ tag: value("tag"), author: value("author"), type: value("type"), from: value("from"), to: value("to"), archived: value("archived"), entry: null });
                          setFiltersOpen(false);
                        }}>
                        <label>
                          Tags
                          <input
                            defaultValue={params.get("tag") || ""}
                            name="tag" maxLength={48}
                          />
                        </label>
                        <label>
                          Source author
                          <input
                            defaultValue={params.get("author") || ""}
                            name="author" maxLength={300}
                          />
                        </label>
                        <label>
                          File type
                          <select
                            name="type" defaultValue={params.get("type") || ""}
                          >
                            <option value="">Any file type</option>
                            <option value="application/pdf">PDF</option>
                            <option value="text/plain">Text / Markdown</option>
                            <option value="text/csv">CSV</option>
                            <option value="application/vnd.openxmlformats-officedocument.wordprocessingml.document">
                              Word (DOCX)
                            </option>
                            <option value="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet">
                              Excel (XLSX)
                            </option>
                            <option value="image/png">PNG</option>
                            <option value="image/jpeg">JPEG</option>
                          </select>
                        </label>
                        <label>
                          Added from
                          <input
                            type="date"
                            name="from" defaultValue={params.get("from") || ""}
                          />
                        </label>
                        <label>
                          Added through
                          <input
                            type="date"
                            name="to" defaultValue={params.get("to") || ""}
                          />
                        </label>
                        {status.data?.canManage && (
                          <label className="archive-checkbox">
                            <input
                              type="checkbox"
                              name="archived" value="1" defaultChecked={params.get("archived") === "1"}
                            />{" "}
                            Archived entries only
                          </label>
                        )}
                        <div className="archive-wide archive-row archive-wrap">
                          <button type="button" onClick={clearFilters}>Clear filters</button>
                          <button className="archive-primary-command" type="submit">Apply filters</button>
                        </div>
                      </form>
                    </div>
                    {(compose || editing) && status.data?.canManage && (
                      <Composer
                        key={editing?.id || `new-${dirId}`}
                        directoryId={editing?.directoryId || dirId!}
                        initial={editing}
                        onDone={() => {
                          setCompose(false);
                          setEditing(undefined);
                        }}
                      />
                    )}
                    {entries.isLoading ? (
                      <p className="archive-notice" role="status">
                        Loading sources…
                      </p>
                    ) : entries.error ? (
                      <p role="alert" className="archive-notice">
                        Couldn’t load sources: {entries.error.message}{" "}
                        <button onClick={() => entries.refetch()}>
                          Retry
                        </button>
                      </p>
                    ) : entries.data?.items.length === 0 ? (
                      <div className="archive-empty">
                        <p>No sources found</p>
                        <p className="archive-muted">
                          {status.data?.canManage
                            ? "Choose a directory to add the first source, or adjust your search."
                            : "This directory has no matching records. Try another directory or adjust your query."}
                        </p>
                      </div>
                    ) : (
                      entries.data?.items.map(entry => {
                        const entryDirectory = directoryLabel(allDirs.find(d => d.id === entry.directoryId), entry.directoryId);
                        const reference = `/archive?entry=${entry.id}${entry.archived ? "&archived=1" : ""}`;
                        const bibliographic = [entry.sourceAuthor, entry.publicationDate, entry.language].filter(Boolean);
                        return (
                          <article className="archive-entry" key={entry.id} id={`entry-${entry.id}`}>
                            <div className="archive-entry-meta">
                              <div className="archive-meta-items">
                                <time dateTime={new Date(entry.createdAt).toISOString()} title={new Date(entry.createdAt).toISOString()}>{sourceDate(entry.createdAt)}</time>
                                {(!dirId || dirId !== entry.directoryId) && <span className="archive-meta-directory"><Folder size={13} aria-hidden="true" />{entryDirectory}</span>}
                                {entry.pinned && <span className="archive-entry-status"><Pin size={13} aria-hidden="true" />Pinned</span>}
                                {entry.archived && <span className="archive-entry-status is-archived"><ArchiveIcon size={13} aria-hidden="true" />Archived</span>}
                              </div>
                              <a className="archive-reference" href={reference} title="Permanent source reference">#{entry.id}</a>
                            </div>
                            {entry.title && <h3>{entryId ? <Highlight text={entry.title} query={params.get("q") || ""} /> : <a href={reference}><Highlight text={entry.title} query={params.get("q") || ""} /></a>}</h3>}
                            {bibliographic.length > 0 && <p className="archive-bibliographic">{bibliographic.join(" · ")}</p>}
                            {entry.description && <p className="archive-description"><Highlight text={entry.description} query={params.get("q") || ""} /></p>}
                            <EntryBody body={entry.body} full={!!entryId} />
                            {entry.sourceUrl && /^https?:\/\//i.test(entry.sourceUrl) && (
                              <p className="archive-source">
                                <a href={entry.sourceUrl} title={entry.sourceUrl} target="_blank" rel="noopener noreferrer">
                                  <ExternalLink size={15} aria-hidden="true" /> Original source <span>{sourceHost(entry.sourceUrl)}</span>
                                </a>
                              </p>
                            )}
                            {entry.tags.length > 0 && (
                              <div className="archive-tags" aria-label="Source tags">
                                {entry.tags.map(tag => <button key={tag} onClick={() => change({ tag, entry: null })}>{tag}</button>)}
                              </div>
                            )}
                            {!!entry.attachments.length && (
                              <div className="archive-attachments" aria-label="Attachments">
                                {entry.attachments.map(file => (
                                  <div className="archive-file" key={file.id}>
                                    <FileText size={20} aria-hidden="true" />
                                    <span className="archive-file-info">
                                      <strong>{file.filename}</strong>
                                      <small>
                                        {file.bytes < 1024 * 1024 ? `${Math.max(1, Math.round(file.bytes / 1024))} KB` : `${(file.bytes / 1024 / 1024).toFixed(2)} MB`} ·{" "}
                                        {file.indexStatus === "indexed" ? "Text indexed"
                                          : file.indexStatus === "indexed-ocr" ? "OCR indexed"
                                          : file.indexStatus === "indexed-ocr-partial" ? "OCR indexed (partial)"
                                          : file.indexStatus === "queued" ? "Index pending" : "Full text not indexed"}
                                      </small>
                                    </span>
                                    <div className="archive-file-actions">
                                      {["application/pdf", "image/png", "image/jpeg", "image/webp"].includes(file.mime) && (
                                        <a href={`/api/archive/files/${file.id}?preview=1`} target="_blank" rel="noopener noreferrer">Preview</a>
                                      )}
                                      <a href={`/api/archive/files/${file.id}`}><Download size={15} aria-hidden="true" /> Download</a>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                            <div className="archive-entry-actions">
                              <RequestCopyButton key={user?.id} entryId={entry.id} requestedUntil={entry.copyRequestedUntil} />
                              <button onClick={() => {
                                navigator.clipboard.writeText(window.location.origin + reference)
                                  .then(() => toast.success("Reference copied"), () => toast.error("Unable to copy reference"));
                              }}><Link2 size={16} aria-hidden="true" /> Copy link</button>
                              {status.data?.canManage && (
                                <div className="archive-staff-actions">
                                  <button onClick={() => {
                                    setEditing(entry);
                                    setCompose(false);
                                    window.scrollTo({ top: 0, behavior: "instant" });
                                  }}><Pencil size={15} aria-hidden="true" /> Edit</button>
                                  <button disabled={moderate.isPending} onClick={() => moderate.mutate({ id: entry.id, pinned: !entry.pinned })}><Pin size={15} aria-hidden="true" /> {entry.pinned ? "Unpin" : "Pin"}</button>
                                  <button disabled={moderate.isPending} onClick={() => {
                                    if (confirm(`${entry.archived ? "Restore" : "Archive"} entry #${entry.id}?`)) moderate.mutate({ id: entry.id, archived: !entry.archived });
                                  }}><ArchiveIcon size={15} aria-hidden="true" /> {entry.archived ? "Restore" : "Archive"}</button>
                                  <select aria-label={`Move entry ${entry.id}`} value="" disabled={moderate.isPending} onChange={e => {
                                    if (e.target.value && confirm("Move this entry to the selected directory?")) moderate.mutate({ id: entry.id, directoryId: e.target.value });
                                  }}>
                                    <option value="">Move to…</option>
                                    {allDirs.filter(d => d.parentId && !d.archived && d.id !== entry.directoryId).map(d => <option key={d.id} value={d.id}>{directoryLabel(d)}</option>)}
                                  </select>
                                </div>
                              )}
                            </div>
                            <details className="archive-entry-details">
                              <summary>Record details</summary>
                              <dl>
                                <div><dt>Added by</dt><dd>{entry.operator || `Account #${entry.authorId}`}</dd></div>
                                <div><dt>Added at (UTC)</dt><dd>{new Date(entry.createdAt).toISOString().slice(0, 16).replace("T", " ")}</dd></div>
                                <div><dt>Directory</dt><dd>{entryDirectory}</dd></div>
                              </dl>
                            </details>
                          </article>
                        );
                      })
                    )}
                    {(page > 0 || (resultCount || 0) > 30) && (
                      <nav className="archive-pagination" aria-label="Archive pagination">
                        <button disabled={!page} onClick={() => { change({ page: String(page - 1) }); window.scrollTo(0, 0); }}><ArrowLeft size={16} aria-hidden="true" /> Previous</button>
                        <span>Page {page + 1} of {Math.max(1, Math.ceil((resultCount || 0) / 30))}</span>
                        <button disabled={(page + 1) * 30 >= (resultCount || 0)} onClick={() => { change({ page: String(page + 1) }); window.scrollTo(0, 0); }}>Next <ArrowRight size={16} aria-hidden="true" /></button>
                      </nav>
                    )}
                  </section>
                </div>
              </>
            )}
          </main>
        </>
      )}
    </div>
  );
}
