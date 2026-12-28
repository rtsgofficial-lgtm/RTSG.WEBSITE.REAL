import { useState } from "react";
import { CheckCircle, Inbox, RefreshCw } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

type RequestFilter = "pending" | "handled" | "all";
const dateTime = (value: Date | string) =>
  new Date(value).toLocaleString(undefined, {
    year: "numeric", month: "short", day: "numeric",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
    timeZone: "UTC", timeZoneName: "short",
  });

export default function ArchiveRequests({ pending }: { pending?: number }) {
  const [filter, setFilter] = useState<RequestFilter>("pending");
  const [page, setPage] = useState(0);
  const utils = trpc.useUtils();
  const requests = trpc.archive.copyRequests.useQuery({ page, filter }, {
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });
  const handle = trpc.archive.handleCopyRequest.useMutation({
    onSuccess: () => {
      if (filter === "pending" && page > 0 && requests.data?.items.length === 1) {
        setPage(page - 1);
      }
      void utils.archive.copyRequests.invalidate();
      void utils.archive.copyRequestCount.invalidate();
      toast.success("Request marked as handled");
    },
    onError: e => toast.error(e.message),
  });

  return (
    <div className="admin-workspace">
      <header className="admin-page-heading">
        <div>
          <h2>Archive Requests</h2>
          <p>Copy requests from signed-in Sources Archive users. Contact the requester and mark the request handled when finished.</p>
        </div>
        <Button className="admin-secondary" variant="outline" disabled={requests.isFetching}
          onClick={() => { void requests.refetch(); void utils.archive.copyRequestCount.invalidate(); }}>
          <RefreshCw size={16} /> Refresh
        </Button>
      </header>
      <section className="admin-data-surface" aria-label="Archive copy request inbox">
        <div className="admin-data-heading archive-request-inbox-heading">
          <h3>{pending === undefined ? "Copy requests" : `${pending} pending request${pending === 1 ? "" : "s"}`}</h3>
          <label className="archive-request-filter">
            <span>Show</span>
            <select value={filter} onChange={e => { setFilter(e.target.value as RequestFilter); setPage(0); }}>
              <option value="pending">Pending</option>
              <option value="handled">Handled</option>
              <option value="all">All requests</option>
            </select>
          </label>
        </div>
        {requests.isError ? (
          <div className="admin-empty" role="alert">
            Unable to load requests. {requests.error.message}
            <Button className="admin-secondary" variant="outline" onClick={() => requests.refetch()}>Try again</Button>
          </div>
        ) : requests.isLoading ? (
          <div className="admin-empty" role="status">Loading requests…</div>
        ) : !requests.data?.items.length ? (
          <div className="admin-empty" role="status">
            <Inbox size={28} aria-hidden="true" />
            {filter === "pending" ? "No pending copy requests." : "No requests found."}
          </div>
        ) : (
          <table className="admin-table archive-request-table">
            <thead><tr>
              <th scope="col">Requested entry</th>
              <th scope="col">Requester</th>
              <th scope="col">Requested (UTC)</th>
              <th scope="col">Status</th>
              <th scope="col">Action</th>
            </tr></thead>
            <tbody>
              {requests.data.items.map(request => (
                <tr key={request.id}>
                  <td>
                    <a className="archive-request-entry-link" href={`/archive?entry=${request.entryId}${request.entryArchived ? "&archived=1" : ""}`} target="_blank" rel="noopener noreferrer">
                      {request.entryTitle || `Untitled entry #${request.entryId}`}
                    </a>
                    <span className="archive-request-detail">Entry #{request.entryId} · {request.directoryName}</span>
                    <span className="archive-request-detail">Request #{request.id}</span>
                  </td>
                  <td data-label="Requester">
                    <strong>{request.requesterName || "Unnamed user"}</strong>
                    {request.requesterEmail ?
                      <a className="archive-request-email" href={`mailto:${encodeURIComponent(request.requesterEmail)}`}>{request.requesterEmail}</a>
                      : <span className="archive-request-detail">No email on file</span>}
                    <span className="archive-request-detail">Account #{request.userId}</span>
                  </td>
                  <td data-label="Requested (UTC)"><time dateTime={new Date(request.requestedAt).toISOString()}>{dateTime(request.requestedAt)}</time></td>
                  <td data-label="Status">
                    <span className={`admin-status admin-status--${request.pending ? "amber" : "green"}`}>
                      <span aria-hidden="true" />{request.pending ? "Pending" : "Handled"}
                    </span>
                    {request.handledAt && <span className="archive-request-detail">{dateTime(request.handledAt)}</span>}
                  </td>
                  <td className="admin-table-actions">
                    {request.pending ? <Button variant="outline" size="sm" className="admin-secondary"
                      disabled={handle.isPending} onClick={() => handle.mutate({ id: request.id })}>
                      <CheckCircle size={15} /> Mark handled
                    </Button> : <span className="archive-request-detail">Resolved</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <nav className="archive-request-pagination" aria-label="Request pages">
          <Button variant="outline" size="sm" className="admin-secondary" disabled={page === 0} onClick={() => setPage(p => p - 1)}>Previous</Button>
          <span>Page {page + 1}</span>
          <Button variant="outline" size="sm" className="admin-secondary" disabled={!requests.data?.hasMore || requests.isFetching} onClick={() => setPage(p => p + 1)}>Next</Button>
        </nav>
      </section>
    </div>
  );
}
