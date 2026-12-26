import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";

export default function ArchiveAdmin() {
  const utils = trpc.useUtils();
  const policy = trpc.archive.policy.useQuery();
  const [code, setCode] = useState("");
  const [page, setPage] = useState(0);
  const grants = trpc.archive.grants.useQuery({ page });
  const dirs = trpc.archive.adminDirectories.useQuery();
  const [editing, setEditing] = useState<{
    id?: string;
    parentId: string | null;
    name: string;
    position: number;
    archived: boolean;
  }>({ parentId: null, name: "", position: 0, archived: false });
  const refresh = () => {
    utils.archive.invalidate();
  };
  const update = trpc.archive.setPolicy.useMutation({
    onSuccess: () => {
      setCode("");
      refresh();
      toast.success("Archive code policy saved");
    },
    onError: e => toast.error(e.message),
  });
  const revoke = trpc.archive.setGrant.useMutation({
    onSuccess: refresh,
    onError: e => toast.error(e.message),
  });
  const saveDir = trpc.archive.saveDirectory.useMutation({
    onSuccess: () => {
      refresh();
      setEditing({ parentId: null, name: "", position: 0, archived: false });
      toast.success("Directory saved");
    },
    onError: e => toast.error(e.message),
  });
  const [auditPage, setAuditPage] = useState(0);
  const logs = trpc.archive.audit.useQuery({ page: auditPage });
  return (
    <section className="p-4 rounded-xl bg-white/5 border border-white/10 space-y-5">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h3 className="font-semibold">Sources Archive — Code Access</h3>
          <p className="text-sm text-muted-foreground">
            Turning this off blocks new redemptions and access through all
            existing code grants. Subscriptions and staff access continue.
            Re-enabling restores unrevoked grants.
          </p>
        </div>
        <Switch
          aria-label="Enable archive code access"
          checked={policy.data?.enabled ?? false}
          disabled={!policy.data || update.isPending}
          onCheckedChange={enabled => update.mutate({ enabled })}
        />
      </div>
      {policy.error && (
        <p role="alert">
          Unable to load archive policy: {policy.error.message}
        </p>
      )}
      <p className="text-sm">
        Status: {policy.data?.enabled ? "ENABLED" : "DISABLED"} · Code:{" "}
        {policy.data?.configured ? "Configured" : "Not configured"}
      </p>
      <form
        className="flex gap-2"
        onSubmit={e => {
          e.preventDefault();
          update.mutate({
            enabled: policy.data?.enabled ?? false,
            newCode: code,
          });
        }}
      >
        <Input
          type="password"
          autoComplete="new-password"
          aria-label="New archive authorization code"
          placeholder="Set or rotate authorization code (8+ characters)"
          value={code}
          onChange={e => setCode(e.target.value)}
          minLength={8}
          maxLength={256}
          required
        />
        <Button disabled={!policy.data || update.isPending || code.length < 8}>
          Save code
        </Button>
      </form>
      <p className="text-sm text-muted-foreground">
        Rotation changes future redemptions. Existing grants persist until
        revoked or code access is disabled.
      </p>
      <h4 className="font-semibold">Individual code grants</h4>
      {grants.error && <p role="alert">{grants.error.message}</p>}
      {grants.data?.length === 0 && (
        <p className="text-sm text-muted-foreground">No code grants yet.</p>
      )}
      {grants.data?.map(g => (
        <div
          key={g.userId}
          className="flex justify-between gap-3 text-sm border-b border-white/10 pb-2"
        >
          <span>
            {g.name || `User #${g.userId}`} · {g.email} ·{" "}
            {g.revoked ? "Revoked" : "Granted"}
          </span>
          <Button
            size="sm"
            variant="outline"
            disabled={revoke.isPending}
            onClick={() => {
              if (
                confirm(
                  `${g.revoked ? "Restore" : "Revoke"} code clearance for this account?`
                )
              )
                revoke.mutate({ userId: g.userId, revoked: !g.revoked });
            }}
          >
            {g.revoked ? "Restore" : "Revoke"}
          </Button>
        </div>
      ))}
      <div className="flex gap-3">
        <Button
          size="sm"
          variant="ghost"
          disabled={!page}
          onClick={() => setPage(page - 1)}
        >
          Previous
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={(grants.data?.length || 0) < 50}
          onClick={() => setPage(page + 1)}
        >
          Next
        </Button>
      </div>
      <h4 className="font-semibold">Archive directories</h4>
      <p className="text-sm text-muted-foreground">
        Select a directory to rename, reorder, archive or restore it. Stable
        links and research materials are preserved.
      </p>
      <select
        aria-label="Edit archive directory"
        className="w-full bg-background border p-2"
        value={editing.id || ""}
        onChange={e => {
          const d = dirs.data?.find(d => d.id === e.target.value);
          setEditing(
            d
              ? { ...d }
              : { parentId: null, name: "", position: 0, archived: false }
          );
        }}
      >
        <option value="">Create directory…</option>
        {dirs.data?.map(d => (
          <option key={d.id} value={d.id}>
            {d.parentId ? "↳ " : ""}
            {d.name}
            {d.archived ? " [archived]" : ""}
          </option>
        ))}
      </select>
      <form
        className="grid gap-3 sm:grid-cols-2"
        onSubmit={e => {
          e.preventDefault();
          saveDir.mutate(editing);
        }}
      >
        <Input
          aria-label="Directory name"
          placeholder="Directory name"
          value={editing.name}
          required
          maxLength={160}
          onChange={e => setEditing({ ...editing, name: e.target.value })}
        />
        <select
          aria-label="Parent category"
          disabled={!!editing.id}
          className="bg-background border p-2"
          value={editing.parentId || ""}
          onChange={e =>
            setEditing({ ...editing, parentId: e.target.value || null })
          }
        >
          <option value="">Top-level category</option>
          {dirs.data
            ?.filter(d => !d.parentId)
            .map(d => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
        </select>
        <label className="text-sm">
          Display order{" "}
          <Input
            type="number"
            min={0}
            max={100000}
            value={editing.position}
            onChange={e =>
              setEditing({ ...editing, position: Number(e.target.value) })
            }
          />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={editing.archived}
            onChange={e =>
              setEditing({ ...editing, archived: e.target.checked })
            }
          />{" "}
          Archived
        </label>
        <Button disabled={saveDir.isPending || !editing.name.trim()}>
          Save directory
        </Button>
      </form>
      <a href="/archive" className="text-primary underline text-sm">
        Open Sources Archive
      </a>
      <details>
        <summary>Archive audit trail</summary>
        <div className="space-y-2 mt-3 text-xs">
          {logs.data?.map(l => (
            <p key={l.id}>
              {new Date(l.createdAt).toLocaleString()} · {l.actor} · {l.action}{" "}
              · {l.target}
            </p>
          ))}
          {logs.error && <p>{logs.error.message}</p>}
          <Button
            variant="ghost"
            size="sm"
            disabled={!auditPage}
            onClick={() => setAuditPage(auditPage - 1)}
          >
            Previous
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={(logs.data?.length || 0) < 50}
            onClick={() => setAuditPage(auditPage + 1)}
          >
            Next
          </Button>
        </div>
      </details>
    </section>
  );
}
