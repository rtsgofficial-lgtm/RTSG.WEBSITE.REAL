import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Streamdown } from "streamdown";
import { useAuth } from "@/_core/hooks/useAuth";
import { useState, useMemo, useEffect } from "react";
import { Plus, Trash2, ArrowRight, Search, Upload, Download, FileText } from "lucide-react";
import { toast } from "sonner";


import { Link } from "wouter";
import CollectionBackground from "@/components/CollectionBackground";
import "./collection.css";

export default function Resources() {

  useEffect(() => {
    const previousTitle = document.title;
    document.title = "Resources | RTSG";
    return () => { document.title = previousTitle; };
  }, []);

  const { user } = useAuth();
  const isAdmin = user?.role === "admin";

  const { data: page } = trpc.pages.getBySlug.useQuery({ slug: "resources" });
  const { data: pdfResources, isLoading: pdfLoading, isError: pdfError, refetch: refetchPdfs } = trpc.pdfResources.list.useQuery();

  const [showAddForm, setShowAddForm] = useState(false);
  const [pdfTitle, setPdfTitle] = useState("");
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [uploadProgress, setUploadProgress] = useState(0);
  const filteredPdfs = useMemo(() => {
    if (!pdfResources) return [];
    if (!searchQuery.trim()) return pdfResources;
    const query = searchQuery.toLowerCase();
    return pdfResources.filter((pdf) => pdf.title.toLowerCase().includes(query));
  }, [pdfResources, searchQuery]);

  const createPdf = trpc.pdfResources.create.useMutation({
    onSuccess: () => {
      toast.success("PDF added successfully");
      setPdfTitle("");
      setPdfFile(null);
      setShowAddForm(false);
      setUploadProgress(0);
      refetchPdfs();
    },
    onError: (err) => {
      toast.error(err.message || "Failed to add PDF");
      setUploadProgress(0);
    },
  });

  const deletePdf = trpc.pdfResources.delete.useMutation({
    onSuccess: () => {
      toast.success("PDF deleted");
      refetchPdfs();
    },
    onError: (err) => {
      toast.error(err.message || "Failed to delete PDF");
    },
  });

  const handleAddPdf = async () => {
    if (!pdfTitle.trim() || !pdfFile) {
      toast.error("Please enter a title and select a PDF file");
      return;
    }
    // Validate MIME type
    if (pdfFile.type !== "application/pdf" && !pdfFile.name.toLowerCase().endsWith(".pdf")) {
      toast.error("Please select a valid PDF file (.pdf)");
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => {
      toast.error("Failed to read file. Please try again.");
      setUploadProgress(0);
    };
    reader.onload = async (e) => {
      const result = e.target?.result;
      if (typeof result !== "string") {
        toast.error("Failed to read file");
        return;
      }
      // Validate PDF magic bytes in the browser before uploading
      const binary = atob(result.split(",")[1] || "");
      if (!binary.startsWith("%PDF-")) {
        toast.error("File does not appear to be a valid PDF");
        return;
      }
      const base64 = result.split(",")[1];
      if (!base64) {
        toast.error("Failed to read file");
        return;
      }
      setUploadProgress(50);
      createPdf.mutate({ title: pdfTitle, pdfFile: base64, filename: pdfFile.name });
    };
    reader.readAsDataURL(pdfFile);
  };

  const pageContent = (page?.content || "").replace(/^\s*# Resources\s*(?:\r?\n|$)/i, "").trim();

  return (
    <div className="collection-page resources-page">
      <CollectionBackground />
      <div className="collection-content">
        <header className="collection-heading resources-heading">
          <h1 className="collection-title">Resources</h1>
          <Link href="/library" className="resources-books-link">
            <span>Books</span>
            <ArrowRight aria-hidden="true" />
          </Link>
        </header>

        <section className="resources-list" aria-labelledby="pdf-heading">
          {pageContent && (
            <div className="resources-copy prose prose-invert prose-sm max-w-none">
              <Streamdown>{pageContent}</Streamdown>
            </div>
          )}
          <div className="resources-list-header">
            <h2 id="pdf-heading">PDF Resources</h2>
            <div className="resources-list-tools">
              {!!pdfResources?.length && (
                <label className="collection-search resources-search">
                  <Search aria-hidden="true" />
                  <input type="search" aria-label="Search PDFs" placeholder="Search PDFs…" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} />
                </label>
              )}
              {isAdmin && (
                <Button onClick={() => setShowAddForm(!showAddForm)} variant="ghost" size="sm" className="gap-2 rounded-none whitespace-nowrap">
                  <Plus className="w-4 h-4" /> Add PDF
                </Button>
              )}
            </div>
          </div>

          {isAdmin && showAddForm && (
            <div className="resources-upload space-y-3">
              <Input aria-label="PDF title" placeholder="PDF Title" value={pdfTitle} onChange={(e) => setPdfTitle(e.target.value)} className="rounded-none" />
              <label className="resources-file-input">
                <Upload className="w-4 h-4" />
                <span>{pdfFile ? pdfFile.name : "Choose PDF file"}</span>
                <input type="file" accept=".pdf,application/pdf" onChange={(e) => setPdfFile(e.target.files?.[0] || null)} className="sr-only" />
              </label>
              <div className="flex gap-2 justify-end">
                <Button onClick={() => {
                  setShowAddForm(false);
                  setPdfFile(null);
                  setUploadProgress(0);
                }} variant="ghost" size="sm" className="rounded-none">Cancel</Button>
                <Button onClick={handleAddPdf} disabled={createPdf.isPending} size="sm" className="rounded-none">
                  {createPdf.isPending ? `Uploading... ${uploadProgress}%` : "Upload PDF"}
                </Button>
              </div>
            </div>
          )}

          {pdfLoading ? (
            <p className="collection-status" role="status">Loading PDFs…</p>
          ) : pdfError ? (
            <p className="collection-status" role="status">PDF resources are temporarily unavailable. <button onClick={() => refetchPdfs()}>Try again</button></p>
          ) : filteredPdfs.length ? (
            <ul className="resources-pdf-list">
              {filteredPdfs.map((pdf) => (
                <li key={pdf.id} className="resources-pdf-row">
                  <a href={`/resources/pdf?url=${encodeURIComponent(pdf.pdfUrl)}&title=${encodeURIComponent(pdf.title)}`} className="resources-pdf-title">
                    <FileText aria-hidden="true" />
                    <span>{pdf.title}</span>
                  </a>
                  <a href={pdf.pdfUrl} download target="_blank" rel="noopener noreferrer" className="resources-icon-action" title="Download PDF" aria-label={`Download ${pdf.title}`}>
                    <Download aria-hidden="true" />
                  </a>
                  {isAdmin && (
                    <button type="button" className="resources-icon-action resources-delete" aria-label={`Delete ${pdf.title}`} onClick={() => {
                      if (confirm(`Delete "${pdf.title}"?`)) deletePdf.mutate({ id: pdf.id });
                    }}>
                      <Trash2 aria-hidden="true" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="collection-status">{pdfResources?.length ? "No PDFs match your search." : "No PDF resources available yet."}</p>
          )}

          <div className="resources-archive-link">
            <a href="/archive">Access archive</a>
          </div>
        </section>
      </div>
    </div>
  );
}
