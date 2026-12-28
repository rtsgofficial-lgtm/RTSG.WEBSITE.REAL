import { createNewsArticlePath } from "@shared/newsSlugs";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Copy, ExternalLink, Facebook, Instagram, Link2, Share2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import "./newsDiscussion.css";

export default function NewsShare({ article }: { article: { id: number; title: string } }) {
  const [shareDialog, setShareDialog] = useState<"instagram" | "copy" | null>(null);
  const url = `https://news.rtsg.org${createNewsArticlePath(article, { subdomain: true })}`;
  const facebook = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`;
  const x = `https://twitter.com/intent/tweet?text=${encodeURIComponent(article.title)}&url=${encodeURIComponent(url)}`;
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Article link copied");
    } catch {
      toast.error("Could not copy automatically. Select and copy the link instead.");
      setShareDialog(current => current ?? "copy");
    }
  };
  const deviceShare = async () => {
    try { await navigator.share({ title: article.title, url }); }
    catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) toast.error("Device sharing is unavailable. Copy the link instead.");
    }
  };
  return <>
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="news-share-trigger"><Share2 size={16} /> Share</button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="news-share-menu">
        <DropdownMenuItem asChild><a href={facebook} target="_blank" rel="noopener noreferrer"><Facebook size={17} /> Facebook <ExternalLink size={13} className="ml-auto opacity-60" /></a></DropdownMenuItem>
        <DropdownMenuItem asChild><a href={x} target="_blank" rel="noopener noreferrer"><span aria-hidden="true" className="news-share-x">𝕏</span> X <ExternalLink size={13} className="ml-auto opacity-60" /></a></DropdownMenuItem>
        <DropdownMenuItem onSelect={() => setShareDialog("instagram")}><Instagram size={17} /> Instagram</DropdownMenuItem>
        <DropdownMenuSeparator />
        {typeof navigator !== "undefined" && typeof navigator.share === "function" && <DropdownMenuItem onSelect={() => void deviceShare()}><Share2 size={17} /> Share via device</DropdownMenuItem>}
        <DropdownMenuItem onSelect={() => void copyLink()}><Link2 size={17} /> Copy article link</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    <Dialog open={shareDialog !== null} onOpenChange={open => { if (!open) setShareDialog(null); }}>
      <DialogContent className="news-share-dialog">
        <DialogTitle>{shareDialog === "instagram" ? "Share on Instagram" : "Copy article link"}</DialogTitle>
        <DialogDescription>{shareDialog === "instagram" ? "Copy the article link and paste it into an Instagram message or a Story link sticker. Instagram doesn’t provide a direct web article-posting button." : "Select the address below and copy it to share this article."}</DialogDescription>
        <input aria-label="Article link" readOnly value={url} onFocus={event => event.target.select()} />
        <div className="news-share-dialog-actions">
          <button type="button" className="news-discussion-primary" onClick={() => void copyLink()}><Copy size={16} /> Copy link</button>
          {shareDialog === "instagram" && <a href="https://www.instagram.com/" target="_blank" rel="noopener noreferrer" className="news-share-trigger"><Instagram size={16} /> Open Instagram <ExternalLink size={13} /></a>}
        </div>
      </DialogContent>
    </Dialog>
  </>;
}
