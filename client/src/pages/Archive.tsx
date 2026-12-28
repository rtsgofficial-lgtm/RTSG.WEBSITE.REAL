import { useEffect, useRef, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { Streamdown } from "streamdown";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "../../../server/routers";
import "./archive.css";

type Entry =
  inferRouterOutputs<AppRouter>["archive"]["entries"]["items"][number];

function RequestCopyButton({ entryId }: { entryId: number }) {
  const [open, setOpen] = useState(false);
  const request = trpc.archive.requestCopy.useMutation({
    onSuccess: () => setOpen(true),
    onError: e => toast.error(e.message || "Unable to send copy request"),
  });
  return (
    <Dialog open={open} onOpenChange={next => { if (!next) setOpen(false); }}>
      <DialogTrigger asChild>
        <button
          type="button"
          className="archive-request-copy"
          disabled={request.isPending}
          onClick={() => request.mutate({ entryId })}
        >
          {request.isPending ? "Sending…" : "Request Copy"}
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
const bootText = `RTSG INFORMATION SYSTEMS\nCENTRAL RESEARCH REPOSITORY\n\nINITIALIZING TERMINAL SESSION...\n\n[ OK ] Establishing secure connection\n[ OK ] Locating remote archive\n[ OK ] Loading repository index\n[ OK ] Authentication interface initialized\n\nNODE: RTSG-ARCHIVE-01\nACCESS LEVEL: RESTRICTED\nSESSION ID: 0xA7C319\n\nAWAITING USER INPUT_`;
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
      setCharacters(Math.floor((bootText.length * elapsed) / 2700));
      if (elapsed >= 2800) onDone();
    }, 40);
    return () => clearInterval(timer);
  }, [onDone]);
  return (
    <div className="archive-boot">
      <p className="archive-eyebrow">RTSG / CONNECTION PROTOCOL</p>
      <pre aria-hidden="true">
        {bootText.slice(0, characters)}
        <span className="archive-cursor">█</span>
      </pre>
      <p role="status" className="sr-only">
        Connecting to the research archive
      </p>
      <button onClick={onDone}>[ SKIP INITIALIZATION ]</button>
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
      toast.success("Transmission saved");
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
        <h2>Add or edit source</h2>
        <button onClick={onDone} disabled={uploading || save.isPending}>
          [ CLOSE ]
        </button>
      </div>
      <label className="archive-title-field">Document title
        <input value={title} onChange={e => setTitle(e.target.value)} maxLength={300} placeholder="Source title" />
      </label>
      <textarea
        aria-label="Archive transmission"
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
        <summary>Source metadata</summary>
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
          &gt; {f.filename}{" "}
          <button
            disabled={uploading}
            onClick={() => setFiles(files.filter(x => x.id !== f.id))}
          >
            [ REMOVE ]
          </button>
        </p>
      ))}
      {uploading && (
        <p role="status">
          UPLOADING: {progress}% <progress value={progress} max={100} />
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
            + Attach file
          </button>{" "}
          <button onClick={() => setPreview(!preview)}>
            [ {preview ? "HIDE PREVIEW" : "MARKDOWN PREVIEW"} ]
          </button>
        </div>
        <button
          className="archive-primary-command"
          disabled={
            uploading || save.isPending || (!body.trim() && !files.length)
          }
          onClick={submit}
        >
          {save.isPending ? "TRANSMITTING…" : "Save source ↵"}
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
  const [directoryOpen, setDirectoryOpen] = useState(() => !window.matchMedia("(max-width: 760px)").matches);
  const allDirs = directories.data || [];
  const categories = allDirs.filter(d => !d.parentId);
  const selectedDir = allDirs.find(d => d.id === dirId);
  const selectedCategory = selectedDir?.parentId || categoryId;
  const categoryName = allDirs.find(d => d.id === selectedCategory)?.name;
  const directoryName = selectedDir
    ? `/${categoryName || selectedDir.parentId}/${selectedDir.name}`
    : categoryName
      ? `/${categoryName}`
      : "/ALL DIRECTORIES";
  function authOption(option: string) {
    if (option === "01" || option === "1")
      navigate(
        `/login?next=${encodeURIComponent(`/archive${search ? `?${search}` : ""}`)}`
      );
    if (option === "02" || option === "2")
      navigate("/login?mode=register&next=%2Farchive");
    if (option === "03" || option === "3")
      user ? checkout.mutate() : navigate("/login?next=%2Farchive");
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
            <div>
              <p className="archive-eyebrow">RTSG INFORMATION SYSTEMS / 01</p>
              <h1>
                CENTRAL SOURCES ARCHIVE
                <span className="archive-cursor" aria-hidden="true">
                  _
                </span>
              </h1>
              <p className="archive-muted">
                ARCHIVAL INFORMATION NETWORK · RESEARCH DIRECTORATE
              </p>
            </div>
            <div className="archive-header-state">
              <span className="archive-dot" />{" "}
              {cleared
                ? "SESSION AUTHORIZED"
                : "RESTRICTED ACCESS"}
              <br />
              <span className="archive-muted">NODE: RTSG-ARCHIVE-01</span>
            </div>
          </header>
          <nav className="archive-commands" aria-label="Archive controls">
            <button
              onClick={() =>
                change({
                  directory: null,
                  category: null,
                  entry: null,
                  q: null,
                  tag: null,
                  author: null,
                  type: null,
                  from: null,
                  to: null,
                  archived: null,
                })
              }
            >
              [ DIRECTORY ]
            </button>
            <button
              disabled={!user || portal.isPending}
              onClick={() => portal.mutate()}
            >
              [ ACCOUNT / BILLING ]
            </button>
            <a href="/">[ RTSG HOME ]</a>
            <button
              onClick={() => {
                sessionStorage.removeItem("archive-booted");
                navigate("/resources");
              }}
            >
              [ DISCONNECT ]
            </button>
            <button
              onClick={() => {
                localStorage.setItem("archive-crt", crt ? "off" : "on");
                setCrt(!crt);
              }}
            >
              [ CRT {crt ? "ON" : "OFF"} ]
            </button>
          </nav>
          <main id="archive-main">
            {status.isLoading ? (
              <p className="archive-notice" role="status">
                VERIFYING SESSION…
              </p>
            ) : status.error ? (
              <div className="archive-notice" role="alert">
                ARCHIVE UNAVAILABLE: {status.error.message}{" "}
                <button onClick={() => status.refetch()}>[ RETRY ]</button>
              </div>
            ) : !cleared ? (
              <div className="archive-gate">
                <div className="archive-gate-index" aria-hidden="true">
                  RESTRICTED
                  <br />
                  REPOSITORY
                  <br />
                  <span>01 / ACCESS CONTROL</span>
                </div>
                <section>
                  <p className="archive-eyebrow">AUTHENTICATION TERMINAL</p>
                  <h2>
                    VALID ARCHIVE
                    <br />
                    CLEARANCE REQUIRED
                  </h2>
                  <p className="archive-warning">
                    ACCESS DENIED —{" "}
                    {user
                      ? `ACCOUNT: ${user.name || user.id}`
                      : "NO AUTHENTICATED ACCOUNT"}
                  </p>
                  <p className="archive-muted">
                    A registered RTSG account is required. Choose an
                    authorization method to continue.
                  </p>
                  <div className="archive-options">
                    {!user && (
                      <>
                        <button onClick={() => authOption("01")}>
                          [01] AUTHENTICATE EXISTING ACCOUNT
                        </button>
                        <button onClick={() => authOption("02")}>
                          [02] REGISTER NEW ACCOUNT
                        </button>
                      </>
                    )}
                    <button
                      disabled={checkout.isPending}
                      onClick={() => authOption("03")}
                    >
                      [03] OBTAIN ARCHIVE CLEARANCE <span>$5 USD / MONTH</span>
                    </button>
                    {status.data?.codeEnabled && (
                      <button onClick={() => authOption("04")}>
                        [04] ENTER OVERRIDE CODE
                      </button>
                    )}
                    <button onClick={() => authOption("05")}>
                      [05] TERMINATE CONNECTION
                    </button>
                  </div>
                  <p className="archive-small archive-muted">
                    Recurring monthly subscription. Unlimited read-only archive
                    access while paid. Cancel through Account / Billing.
                  </p>
                  {!status.data?.codeEnabled && (
                    <p className="archive-warning">
                      MANUAL CODE ACCESS: DISABLED BY ADMINISTRATOR
                    </p>
                  )}
                  {params.get("payment") === "processing" && (
                    <p role="status">
                      PAYMENT CONFIRMATION PENDING. Access updates after Stripe
                      verification.{" "}
                      <button onClick={() => status.refetch()}>
                        [ CHECK CLEARANCE ]
                      </button>
                    </p>
                  )}
                  {showCode &&
                    status.data?.codeEnabled &&
                    (user ? (
                      <form
                        className="archive-code-form"
                        onSubmit={e => {
                          e.preventDefault();
                          redeem.mutate({ code });
                        }}
                      >
                        <label>
                          ENTER OVERRIDE CODE
                          <input
                            type="password"
                            autoComplete="off"
                            value={code}
                            onChange={e => setCode(e.target.value)}
                            required
                            maxLength={256}
                          />
                        </label>
                        <button disabled={redeem.isPending}>
                          [{" "}
                          {redeem.isPending
                            ? "VERIFYING…"
                            : "VERIFY CREDENTIALS"}{" "}
                          ]
                        </button>
                      </form>
                    ) : (
                      <p>
                        Authenticate your RTSG account before entering a code.{" "}
                        <button onClick={() => authOption("01")}>
                          [ LOG IN ]
                        </button>
                      </p>
                    ))}
                  <form
                    className="archive-command-input"
                    onSubmit={e => {
                      e.preventDefault();
                      authOption(command);
                    }}
                  >
                    <label>
                      SELECT OPTION:{" "}
                      <input
                        value={command}
                        onChange={e => setCommand(e.target.value)}
                        inputMode="numeric"
                        maxLength={2}
                        aria-label="Terminal option number"
                      />
                    </label>
                    <button>[ ENTER ]</button>
                  </form>
                </section>
              </div>
            ) : (
              <>
                <form
                  className="archive-query"
                  role="search"
                  onSubmit={e => {
                    e.preventDefault();
                    change({
                      q: query || null,
                      entry: null,
                      sort: query ? "relevance" : "newest",
                    });
                  }}
                >
                  <label htmlFor="archive-query">Search archive</label>
                  <input
                    id="archive-query"
                    ref={searchRef}
                    value={query}
                    onChange={e => setQuery(e.target.value)}
                    placeholder='Keywords or "exact phrase"…'
                    maxLength={300}
                  />
                  <kbd>⌘ / CTRL K</kbd>
                  <button>Search</button>
                </form>
                <nav
                  className="archive-categories"
                  aria-label="Archive categories"
                >
                  <button
                    aria-current={!selectedCategory ? "page" : undefined}
                    onClick={() =>
                      change({ category: null, directory: null, entry: null })
                    }
                  >
                    00 / ALL
                  </button>
                  {categories.map((c, i) => (
                    <button
                      key={c.id}
                      aria-current={
                        selectedCategory === c.id ? "page" : undefined
                      }
                      onClick={() =>
                        change({ category: c.id, directory: null, entry: null })
                      }
                    >
                      {String(i + 1).padStart(2, "0")} / {c.name.toUpperCase()}
                      {c.archived ? " [ARCHIVED]" : ""}
                    </button>
                  ))}
                </nav>
                {directories.error && (
                  <p role="alert" className="archive-notice">
                    DIRECTORY ERROR: {directories.error.message}{" "}
                    <button onClick={() => directories.refetch()}>
                      [ RETRY ]
                    </button>
                  </p>
                )}
                <div className="archive-workspace">
                  <aside className="archive-sidebar">
                    <details open={directoryOpen} onToggle={e => setDirectoryOpen(e.currentTarget.open)}>
                      <summary>Browse directories</summary>
                      <p className="archive-small archive-muted">
                        {categoryName || "ALL REPOSITORIES"}
                      </p>
                      <nav aria-label="Archive subcategories">
                        {allDirs
                          .filter(
                            d =>
                              d.parentId &&
                              (!selectedCategory ||
                                d.parentId === selectedCategory)
                          )
                          .map(d => (
                            <button
                              key={d.id}
                              aria-current={dirId === d.id ? "page" : undefined}
                              onClick={() => {
                                change({
                                  directory: d.id,
                                  category: d.parentId,
                                  entry: null,
                                });
                                if (window.matchMedia("(max-width: 760px)").matches) setDirectoryOpen(false);
                              }}
                            >
                              &gt; {d.name}
                              {d.archived ? " [A]" : ""}
                            </button>
                          ))}
                      </nav>
                    </details>
                  </aside>
                  <section className="archive-feed">
                    <div className="archive-feed-heading">
                      <div>
                        <p className="archive-eyebrow">
                          Research collection
                        </p>
                        <h2>
                          {entryId
                            ? `ENTRY #${String(entryId).padStart(6, "0")}`
                            : directoryName}
                        </h2>
                        <p className="archive-small archive-muted">
                          {entries.data?.total ?? "—"} ENTRIES ·{" "}
                          {params.get("q")
                            ? `QUERY: ${params.get("q")}`
                            : "PERSISTENT RESEARCH RECORD"}
                        </p>
                      </div>
                      {status.data?.canManage &&
                        dirId &&
                        !selectedDir?.archived && (
                          <button
                            className="archive-primary-command"
                            onClick={() => {
                              setEditing(undefined);
                              setCompose(!compose);
                            }}
                          >
                            + Add source
                          </button>
                        )}
                    </div>
                    <details className="archive-filters">
                      <summary>Search filters & sorting</summary>
                      <form className="archive-metadata" key={search}
                        onSubmit={e => {
                          e.preventDefault();
                          const data = new FormData(e.currentTarget);
                          const value = (key: string) => String(data.get(key) || "").trim() || null;
                          change({ tag: value("tag"), author: value("author"), type: value("type"), sort: value("sort"), from: value("from"), to: value("to"), archived: value("archived"), entry: null });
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
                          Order
                          <select
                            name="sort" defaultValue={sort}
                          >
                            <option value="newest">Newest first</option>
                            <option value="oldest">Oldest first</option>
                            <option value="relevance">Relevance</option>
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
                          <label>
                            <input
                              type="checkbox"
                              name="archived" value="1" defaultChecked={params.get("archived") === "1"}
                            />{" "}
                            Show archived entries
                          </label>
                        )}
                        <div className="archive-wide archive-row archive-wrap">
                          <button type="button" onClick={() => change({tag:null,author:null,type:null,sort:null,from:null,to:null,archived:null})}>Clear filters</button>
                          <button className="archive-primary-command" type="submit">Apply filters</button>
                        </div>
                      </form>
                    </details>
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
                        QUERYING REPOSITORY…
                      </p>
                    ) : entries.error ? (
                      <p role="alert" className="archive-notice">
                        QUERY FAILED: {entries.error.message}{" "}
                        <button onClick={() => entries.refetch()}>
                          [ RETRY ]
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
                      entries.data?.items.map(entry => (
                        <article
                          className="archive-entry"
                          key={entry.id}
                          id={`entry-${entry.id}`}
                        >
                          <div className="archive-row archive-small">
                            <a href={`/archive?entry=${entry.id}`}>
                              ENTRY #{String(entry.id).padStart(6, "0")}
                            </a>
                            <span className="archive-warning">
                              {entry.pinned ? "PINNED " : ""}
                              {entry.archived ? "ARCHIVED" : ""}
                            </span>
                          </div>
                          <p className="archive-small archive-muted">
                            TRANSMITTED:{" "}
                            {new Date(entry.createdAt)
                              .toISOString()
                              .slice(0, 16)
                              .replace("T", " ")}{" "}
                            UTC
                            <br />
                            OPERATOR: {entry.operator || `#${entry.authorId}`} ·
                            /
                            {allDirs.find(d => d.id === entry.directoryId)
                              ?.name || entry.directoryId}
                          </p>
                          {entry.title && (
                            <h3>
                              <Highlight
                                text={entry.title}
                                query={params.get("q") || ""}
                              />
                            </h3>
                          )}
                          {entry.description && (
                            <p>
                              <Highlight
                                text={entry.description}
                                query={params.get("q") || ""}
                              />
                            </p>
                          )}
                          <div className="archive-markdown">
                            <Markdown text={entry.body} />
                          </div>
                          {(entry.sourceAuthor ||
                            entry.publicationDate ||
                            entry.language) && (
                            <p className="archive-small archive-muted">
                              SOURCE: {entry.sourceAuthor}{" "}
                              {entry.publicationDate}{" "}
                              {entry.language && `· ${entry.language}`}
                            </p>
                          )}
                          {entry.sourceUrl && (
                            <p className="archive-source">
                              <a
                                href={entry.sourceUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                SOURCE URL: {entry.sourceUrl}
                              </a>
                            </p>
                          )}
                          {entry.tags.length > 0 && (
                            <p className="archive-small">
                              TAGS:{" "}
                              {entry.tags.map(tag => (
                                <button
                                  key={tag}
                                  onClick={() => change({ tag, entry: null })}
                                >
                                  [{tag}]{" "}
                                </button>
                              ))}
                            </p>
                          )}
                          {!!entry.attachments.length && (
                            <div className="archive-attachments">
                              <p className="archive-small archive-muted">
                                ATTACHMENTS / {entry.attachments.length}
                              </p>
                              {entry.attachments.map(file => (
                                <div className="archive-file" key={file.id}>
                                  <span>
                                    &gt; {file.filename}{" "}
                                    <small>
                                      {(file.bytes / 1024 / 1024).toFixed(2)} MB
                                      ·{" "}
                                      {file.indexStatus === "indexed"
                                        ? "Text indexed"
                                        : file.indexStatus === "indexed-ocr"
                                          ? "OCR indexed"
                                          : file.indexStatus === "indexed-ocr-partial"
                                            ? "OCR indexed (partial)"
                                            : file.indexStatus === "queued"
                                              ? "Index pending"
                                              : "Full text not indexed"}
                                    </small>
                                  </span>
                                  <span>
                                    {[
                                      "application/pdf",
                                      "image/png",
                                      "image/jpeg",
                                      "image/webp",
                                    ].includes(file.mime) && (
                                      <a
                                        href={`/api/archive/files/${file.id}?preview=1`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                      >
                                        Preview{" "}
                                      </a>
                                    )}
                                    <a href={`/api/archive/files/${file.id}`}>
                                      Download
                                    </a>
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                          <div className="archive-entry-actions">
                            <RequestCopyButton key={user?.id} entryId={entry.id} />
                            <button
                              onClick={() => {
                                navigator.clipboard
                                  .writeText(
                                    `${window.location.origin}/archive?entry=${entry.id}`
                                  )
                                  .then(
                                    () => toast.success("Reference copied"),
                                    () =>
                                      toast.error("Unable to copy reference")
                                  );
                              }}
                            >
                              [ COPY REFERENCE ]
                            </button>
                            {status.data?.canManage && (
                              <>
                                <button
                                  onClick={() => {
                                    setEditing(entry);
                                    setCompose(false);
                                    window.scrollTo({
                                      top: 0,
                                      behavior: "instant",
                                    });
                                  }}
                                >
                                  [ EDIT ]
                                </button>
                                <button
                                  disabled={moderate.isPending}
                                  onClick={() =>
                                    moderate.mutate({
                                      id: entry.id,
                                      pinned: !entry.pinned,
                                    })
                                  }
                                >
                                  [ {entry.pinned ? "UNPIN" : "PIN"} ]
                                </button>
                                <button
                                  disabled={moderate.isPending}
                                  onClick={() => {
                                    if (
                                      confirm(
                                        `${entry.archived ? "Restore" : "Archive"} entry #${entry.id}?`
                                      )
                                    )
                                      moderate.mutate({
                                        id: entry.id,
                                        archived: !entry.archived,
                                      });
                                  }}
                                >
                                  [ {entry.archived ? "RESTORE" : "ARCHIVE"} ]
                                </button>
                                <select
                                  aria-label={`Move entry ${entry.id}`}
                                  value=""
                                  disabled={moderate.isPending}
                                  onChange={e => {
                                    if (
                                      e.target.value &&
                                      confirm(
                                        "Move this entry to the selected directory?"
                                      )
                                    )
                                      moderate.mutate({
                                        id: entry.id,
                                        directoryId: e.target.value,
                                      });
                                  }}
                                >
                                  <option value="">MOVE TO…</option>
                                  {allDirs
                                    .filter(
                                      d =>
                                        d.parentId &&
                                        !d.archived &&
                                        d.id !== entry.directoryId
                                    )
                                    .map(d => (
                                      <option key={d.id} value={d.id}>
                                        {d.name}
                                      </option>
                                    ))}
                                </select>
                              </>
                            )}
                          </div>
                        </article>
                      ))
                    )}
                    <nav
                      className="archive-pagination"
                      aria-label="Archive pagination"
                    >
                      <button
                        disabled={!page}
                        onClick={() => change({ page: String(page - 1) })}
                      >
                        [ ← PREVIOUS ]
                      </button>
                      <span>
                        PAGE {page + 1} /{" "}
                        {Math.max(
                          1,
                          Math.ceil((entries.data?.total || 0) / 30)
                        )}
                      </span>
                      <button
                        disabled={(page + 1) * 30 >= (entries.data?.total || 0)}
                        onClick={() => change({ page: String(page + 1) })}
                      >
                        [ NEXT → ]
                      </button>
                    </nav>
                  </section>
                </div>
              </>
            )}
          </main>
          <footer className="archive-status">
            <span>SYSTEM: {status.error ? "UNAVAILABLE" : "ONLINE"}</span>
            <span>
              CLEARANCE:{" "}
              {status.data?.canManage
                ? user?.role.toUpperCase()
                : cleared
                  ? "RESEARCHER"
                  : "NONE"}
            </span>
            <span>
              {cleared ? directoryName : "AWAITING AUTHORIZATION"}
            </span>
            <span>RTSG / ARCHIVE-01</span>
          </footer>
        </>
      )}
    </div>
  );
}
