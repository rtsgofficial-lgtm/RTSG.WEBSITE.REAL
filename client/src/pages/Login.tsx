import { Button } from "@/components/ui/button";
import {
  TurnstileWidget,
  type TurnstileWidgetHandle,
} from "@/components/TurnstileWidget";
import { trpc } from "@/lib/trpc";
import { Lock, Mail, User } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { NEWS_COMMENT_EMAIL_KEY, newsDiscussionReturnPath } from "@shared/newsDiscussion";
import { toast } from "sonner";
import { useLocation } from "wouter";

export default function Login() {
  const [, navigate] = useLocation();
  const utils = trpc.useUtils();

  const loginParams = new URLSearchParams(window.location.search);
  const returnPath = loginParams.get("next");
  const newsReturn = newsDiscussionReturnPath(returnPath, window.location.hostname === "news.rtsg.org");
  const destination = newsReturn ?? (returnPath?.startsWith("/archive") && !returnPath.startsWith("//") && !returnPath.includes("\\") ? returnPath : "/");
  const [mode, setMode] = useState<"login" | "register">(loginParams.get("mode") === "register" ? "register" : "login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState(() => {
    if (!newsReturn) return "";
    try { return sessionStorage.getItem(NEWS_COMMENT_EMAIL_KEY) ?? ""; }
    catch { return ""; }
  });
  useEffect(() => {
    if (!newsReturn) return;
    try { sessionStorage.removeItem(NEWS_COMMENT_EMAIL_KEY); } catch { /* Storage may be unavailable. */ }
  }, [newsReturn]);
  const [password, setPassword] = useState("");
  const [registrationMessage, setRegistrationMessage] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const turnstileRef = useRef<TurnstileWidgetHandle | null>(null);

  const login = trpc.auth.login.useMutation({
    onSuccess: async data => {
      // Only report success once a new request authenticates using the cookie.
      await utils.auth.me.cancel();
      await utils.auth.me.invalidate(undefined, { refetchType: "none" });
      try {
        const session = await utils.auth.me.fetch();
        if (!session || session.id !== data.user.id) throw new Error("Session not retained");
      } catch {
        utils.auth.me.setData(undefined, null);
        turnstileRef.current?.reset();
        toast.error("Your password was accepted, but the session could not be established. Try again after clearing RTSG site cookies.");
        return;
      }
      toast.success("Signed in successfully.");
      navigate(destination);
    },
    onError: err => {
      turnstileRef.current?.reset();
      toast.error(err.message);
    },
  });

  const register = trpc.auth.register.useMutation({
    onSuccess: data => {
      setRegistrationMessage(data.message);
      setPassword("");
      turnstileRef.current?.reset();
    },
    onError: err => {
      turnstileRef.current?.reset();
      toast.error(err.message);
    },
  });

  const isPending = login.isPending || register.isPending;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!turnstileToken) {
      toast.error("Complete the security check before continuing.");
      return;
    }

    if (mode === "register") {
      setRegistrationMessage("");
      register.mutate({ name, email, turnstileToken });
    } else {
      login.mutate({ email, password, turnstileToken });
    }
  };

  return (
    <div className="min-h-[80vh] flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm glass rounded-2xl p-8 animate-fade-in">
        <div className="text-center mb-8">
          <div className="w-14 h-14 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center mx-auto mb-4">
            <Lock className="w-7 h-7 text-primary" />
          </div>

          <h1 className="text-xl font-bold text-foreground">
            {mode === "login" ? "Sign In" : "Create Account"}
          </h1>

          <p className="text-sm text-muted-foreground mt-1">
            {mode === "login"
              ? "Sign in to publish, comment, and manage your profile."
              : newsReturn ? "Create an RTSG account to join the News discussion." : "Create an RTSG account."}
          </p>
          {mode === "login" && <p className="mt-3 text-xs leading-relaxed text-muted-foreground">For your security, existing accounts must verify their email once using Forgot password.</p>}
        </div>

        {registrationMessage && mode === "register" ? (
          <div className="space-y-4" role="status">
            <p className="rounded-xl border border-white/10 bg-white/5 p-4 text-sm leading-relaxed">{registrationMessage}</p>
            <p className="text-sm text-muted-foreground">Check your inbox and spam folder. You will choose your password after verifying your email.</p>
            <a href="/forgot-password" className="block text-center text-sm text-foreground underline underline-offset-4">Request a new link</a>
          </div>
        ) : <form onSubmit={handleSubmit} className="space-y-4">
          {mode === "register" && (
            <div>
              <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2 block">
                Display Name
              </label>
              <div className="relative">
                <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <input
                  type="text"
                  value={name}
                  onChange={e => setName(e.target.value)}
                  required={mode === "register"}
                  minLength={1}
                  maxLength={100}
                  className="w-full pl-10 pr-4 py-3 rounded-xl bg-white/5 border border-white/10 text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary/50 focus:ring-1 focus:ring-primary/30 transition-all"
                  placeholder="Your name"
                />
              </div>
            </div>
          )}

          <div>
            <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2 block">
              Email
            </label>
            <div className="relative">
              <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <input
                type="email"
                autoComplete="email"
                maxLength={320}
                value={email}
                onChange={e => setEmail(e.target.value)}
                required
                className="w-full pl-10 pr-4 py-3 rounded-xl bg-white/5 border border-white/10 text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary/50 focus:ring-1 focus:ring-primary/30 transition-all"
                placeholder="you@example.com"
              />
            </div>
          </div>

          {mode === "login" && <div>
            <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2 block">
              Password
            </label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <input
                type="password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                required
                minLength={1}
                maxLength={1024}
                autoComplete="current-password"
                className="w-full pl-10 pr-4 py-3 rounded-xl bg-white/5 border border-white/10 text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary/50 focus:ring-1 focus:ring-primary/30 transition-all"
                placeholder="••••••••"
              />
            </div>
            <a
              href="/forgot-password"
              className="mt-2 inline-block text-xs text-muted-foreground hover:text-foreground transition-colors"
            >
              Forgot password? / Verify existing account
            </a>
          </div>}
          {mode === "register" && <p className="text-sm text-muted-foreground">We'll email a secure link to verify your address and set your password.</p>}

          <TurnstileWidget
            key={mode}
            ref={turnstileRef}
            action={mode === "register" ? "register" : "login"}
            onTokenChange={setTurnstileToken}
          />

          <Button
            type="submit"
            disabled={isPending || !turnstileToken}
            className="w-full rounded-xl py-5 gap-2 bg-primary hover:bg-primary/90 text-primary-foreground font-medium transition-transform duration-150 active:scale-[0.97] mt-6"
          >
            {isPending
              ? "Processing..."
              : mode === "login"
                ? "Sign In"
                : "Send verification link"}
          </Button>
        </form>}

        <button
          type="button"
          disabled={isPending}
          onClick={() => {
            setMode(mode === "login" ? "register" : "login");
            setPassword("");
            setRegistrationMessage("");
            setTurnstileToken("");
            turnstileRef.current?.reset();
          }}
          className="glitch-hover w-full text-center text-sm text-muted-foreground hover:text-foreground mt-6 transition-colors"
        >
          {mode === "login"
            ? "Need an account? Create one"
            : "Already have an account? Sign in"}
        </button>
      </div>
    </div>
  );
}
