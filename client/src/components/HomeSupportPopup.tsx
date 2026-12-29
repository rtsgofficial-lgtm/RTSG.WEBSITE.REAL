import { RTSG_SOCIALS } from "@shared/siteIdentity";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Heart, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "wouter";

const SESSION_KEY = "rtsg-home-support-seen";
let shownInPage = false;

export default function HomeSupportPopup() {
  const [open, setOpen] = useState(false);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    if (shownInPage) return;
    try {
      if (window.sessionStorage.getItem(SESSION_KEY)) return;
      window.sessionStorage.setItem(SESSION_KEY, "1");
    } catch {
      // Keep repeat visits quiet within the current page if storage is blocked.
    }
    shownInPage = true;
    setOpen(true);
  }, []);

  return (
    <AnimatePresence>
      {open && (
        <motion.aside
          aria-label="Support RTSG"
          className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-40 ml-auto max-w-[22rem] rounded-lg border border-white/15 border-t-primary/70 bg-[#100c0e] p-4 text-white shadow-2xl sm:left-auto sm:right-5 sm:bottom-5"
          initial={reduceMotion ? false : { opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.97 }}
          transition={{ duration: reduceMotion ? 0 : 0.22, ease: [0.22, 1, 0.36, 1] }}
          style={{ transformOrigin: "bottom right" }}
        >
          <button
            type="button"
            aria-label="Dismiss support prompt"
            onClick={() => setOpen(false)}
            className="absolute right-2 top-2 grid size-9 place-items-center rounded-md text-white/65 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-primary"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
          <h2 className="pr-9 text-base font-semibold">Welcome to RTSG.</h2>
          <p className="mt-2 text-sm leading-relaxed text-white/75">
            We are a viewer-funded organization.<br />
            Please consider donating to us or joining our Patreon for special benefits.
          </p>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <Link
              href="/donate"
              className="flex min-h-10 items-center justify-center gap-2 rounded-md bg-primary px-2 text-center text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <Heart className="size-4" aria-hidden="true" />
              Donate
            </Link>
            <a
              href={RTSG_SOCIALS.patreon}
              className="flex min-h-10 items-center justify-center rounded-md border border-white/20 px-2 text-center text-sm font-semibold transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              Patreon
            </a>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
