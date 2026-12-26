import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { ArrowLeft, BookOpen, Search } from "lucide-react";
import { libraryBooks, type LibraryBook, libraryCoverCandidates } from "@shared/libraryBooks";
import CollectionBackground from "@/components/CollectionBackground";
import "./collection.css";

const coverCache = new Map<number, string | null>();

function BookCover({ book }: { book: LibraryBook }) {
  const holder = useRef<HTMLDivElement>(null);
  const [sources, setSources] = useState<string[]>(() => {
    const cached = coverCache.get(book.id);
    return cached === null
      ? []
      : Array.from(new Set([...(cached ? [cached] : []), ...libraryCoverCandidates(book.id)]));
  });
  const [sourceIndex, setSourceIndex] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [nearViewport, setNearViewport] = useState(false);
  const [lookupComplete, setLookupComplete] = useState(() => coverCache.get(book.id) === null);
  const src = sources[sourceIndex] ?? null;

  useEffect(() => {
    if (!holder.current || nearViewport) return;
    if (!("IntersectionObserver" in window)) {
      setNearViewport(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setNearViewport(true);
        observer.disconnect();
      }
    }, { rootMargin: "240px 0px" });
    observer.observe(holder.current);
    return () => observer.disconnect();
  }, [nearViewport]);

  useEffect(() => {
    if (!nearViewport || src || lookupComplete) return;
    let active = true;
    fetch(`/api/library/covers/${book.id}`)
      .then(response => {
        if (!response.ok) throw new Error("Cover lookup unavailable");
        return response.json() as Promise<{ coverUrl: string | null }>;
      })
      .then(({ coverUrl }) => {
        if (!active) return;
        setLookupComplete(true);
        if (coverUrl && !sources.includes(coverUrl)) {
          setSources(previous => [...previous, coverUrl]);
        } else {
          coverCache.set(book.id, null);
        }
      })
      .catch(() => {
        if (active) setLookupComplete(true);
      });
    return () => { active = false; };
  }, [book.id, nearViewport, src, lookupComplete, sources]);

  const onImageError = () => {
    setLoaded(false);
    setSourceIndex(previous => previous + 1);
    if (lookupComplete && sourceIndex === sources.length - 1) {
      coverCache.set(book.id, null);
    }
  };

  return (
    <div className="library-cover" ref={holder}>
      <div className="library-cover-missing" aria-hidden="true">
        <BookOpen />
        <span>{book.title.split(":")[0]}</span>
        {lookupComplete && !src && <small>Cover unavailable</small>}
      </div>
      {nearViewport && src && (
        <img
          key={src}
          src={src}
          alt={`Cover of ${book.title}`}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          className={loaded ? "library-cover-image is-loaded" : "library-cover-image"}
          onLoad={event => {
            if (event.currentTarget.naturalWidth <= 1) onImageError();
            else {
              setLoaded(true);
              coverCache.set(book.id, event.currentTarget.src);
            }
          }}
          onError={onImageError}
        />
      )}
    </div>
  );
}

export default function Library() {
  const [search, setSearch] = useState("");
  useEffect(() => {
    const previousTitle = document.title;
    document.title = "Books | RTSG";
    return () => { document.title = previousTitle; };
  }, []);
  const books = useMemo(() => {
    const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const words = normalize(search).trim().split(/\s+/).filter(Boolean);
    return libraryBooks.filter(book => words.every(word => normalize(`${book.title} ${book.author}`).includes(word)));
  }, [search]);

  return (
    <div className="collection-page library-page">
      <CollectionBackground />
      <div className="collection-content">
        <div className="library-back">
          <Link href="/resources"><ArrowLeft aria-hidden="true" /> Resources</Link>
        </div>
        <header className="collection-heading library-heading">
          <h1 className="collection-title">Books</h1>
          <p>A collection of tomes by RTSG.</p>
        </header>

        <div className="library-toolbar">
          <label className="collection-search">
            <Search aria-hidden="true" />
            <input type="search" aria-label="Search books by title or author" placeholder="Search books or authors" value={search} onChange={event => setSearch(event.target.value)} />
          </label>
          <span role="status" aria-live="polite">{books.length} {books.length === 1 ? "book" : "books"}</span>
        </div>

        <ul className="library-grid">
          {books.map(book => (
            <li className="library-book" key={book.id}>
              <BookCover book={book} />
              <h2>{book.title}</h2>
              <p>{book.author}</p>
            </li>
          ))}
        </ul>
        {!books.length && <p className="collection-status">No books match your search.</p>}
      </div>
    </div>
  );
}
