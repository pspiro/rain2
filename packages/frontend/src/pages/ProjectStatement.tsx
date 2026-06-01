import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { ProjectDetail, Invoice, Client } from '@rain2/shared';
import { api } from '../api';

export function ProjectStatement(): JSX.Element {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const [project, setProject] = useState<ProjectDetail | null>(null);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [client, setClient] = useState<Client | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async (): Promise<void> => {
    setError(null);
    try {
      const [p, inv, clients] = await Promise.all([
        api.getProject(id),
        api.getInvoices(id),
        api.getClients(),
      ]);
      setProject(p);
      setInvoices(inv);
      setClient(clients.find((c) => c.id === p.clientId) ?? null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [id]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (!project) {
    return (
      <div className="container">
        <Link to="/">← Dashboard</Link>
        {error && <p className="error">{error}</p>}
      </div>
    );
  }

  const drafts = invoices.filter((inv) => inv.status === 'created');

  function openTransaction(type: 'invoice' | 'payment', refId: string): void {
    navigate(type === 'invoice' ? `/projects/${id}/invoices/${refId}` : `/projects/${id}/payments/${refId}`);
  }

  // For payments the ledger description is "<method> via <provider>"; turn the
  // provider into a friendly label (e.g. "Stripe payment", "manual payment").
  function typeLabel(t: { type: 'invoice' | 'payment'; description?: string }): string {
    if (t.type === 'invoice') return 'invoice';
    const provider = (t.description ?? '').split(' via ')[1]?.trim();
    const labels: Record<string, string> = {
      stripe: 'Stripe payment',
      coinbase: 'Coinbase payment',
      manual: 'manual payment',
    };
    return (provider && labels[provider]) || 'payment';
  }

  return (
    <div className="container wide">
      <div className="topbar">
        <h1>{project.name}</h1>
        <Link to="/">← Dashboard</Link>
      </div>
      {error && <p className="error">{error}</p>}

      <div className="cols">
        {/* ---- Left: project details ---- */}
        <div className="card">
          <h2>Details</h2>
          <dl className="kv">
            <dt>Client</dt>
            <dd>{client?.name ?? '—'}</dd>

            <dt>Description</dt>
            <dd>{project.description?.trim() ? project.description : <span className="muted">No description</span>}</dd>

            {project.dateStarted && (<><dt>Date started</dt><dd>{project.dateStarted}</dd></>)}
            {project.estimatedAmount != null && (<><dt>Estimated</dt><dd>${project.estimatedAmount.toFixed(2)}</dd></>)}
            {project.notToExceedAmount != null && (
              <><dt>Not-to-exceed (display only)</dt><dd>${project.notToExceedAmount.toFixed(2)}</dd></>
            )}

            <dt>Balance</dt>
            <dd className="balance">${project.balance.toFixed(2)}</dd>
          </dl>

          <div className="btn-row">
            <button onClick={() => navigate(`/projects/${id}/invoices/new`)}>Create invoice</button>
            <button className="secondary" onClick={() => navigate(`/projects/${id}/payments/new`)}>
              Add manual payment
            </button>
          </div>
        </div>

        {/* ---- Right: statement ---- */}
        <div className="card">
          <h2>Statement</h2>
          <table>
            <thead>
              <tr><th>Date</th><th>Type</th><th className="right">Amount</th><th className="right"></th></tr>
            </thead>
            <tbody>
              {project.transactions.map((t, i) => (
                <tr
                  key={`${t.type}-${t.refId}-${i}`}
                  className="clickable"
                  onClick={() => openTransaction(t.type, t.refId)}
                >
                  <td>{t.date}</td>
                  <td>{typeLabel(t)}</td>
                  <td className="right">${t.amount.toFixed(2)}</td>
                  <td className="right">
                    <button
                      className="icon-btn"
                      title={t.type === 'invoice' ? 'View / edit invoice' : 'View payment'}
                      aria-label={t.type === 'invoice' ? 'View or edit invoice' : 'View payment'}
                      onClick={(e) => { e.stopPropagation(); openTransaction(t.type, t.refId); }}
                    >
                      {t.type === 'invoice' ? '✏️' : '🔍'}
                    </button>
                  </td>
                </tr>
              ))}
              {project.transactions.length === 0 && (
                <tr><td colSpan={4} className="muted">No sent invoices or payments yet.</td></tr>
              )}
            </tbody>
          </table>
          <p className="balance right" style={{ marginTop: 12 }}>Balance: ${project.balance.toFixed(2)}</p>

          {drafts.length > 0 && (
            <div style={{ marginTop: 20 }}>
              <h3 style={{ fontSize: 15, margin: '0 0 4px' }}>Draft invoices</h3>
              <p className="muted" style={{ marginTop: 0 }}>Not yet sent — they don’t affect the balance. Open one to send it.</p>
              <table>
                <thead><tr><th>Date</th><th>Status</th><th className="right">Total</th><th className="right"></th></tr></thead>
                <tbody>
                  {drafts.map((inv) => (
                    <tr
                      key={inv.id}
                      className="clickable"
                      onClick={() => navigate(`/projects/${id}/invoices/${inv.id}`)}
                    >
                      <td>{inv.invoiceDate}</td>
                      <td>{inv.status}</td>
                      <td className="right">${inv.total.toFixed(2)}</td>
                      <td className="right">
                        <button
                          className="icon-btn"
                          title="View / edit invoice"
                          aria-label="View or edit invoice"
                          onClick={(e) => { e.stopPropagation(); navigate(`/projects/${id}/invoices/${inv.id}`); }}
                        >
                          ✏️
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
