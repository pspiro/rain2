import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { ProjectDetail, Invoice, LineItem } from '@rain2/shared';
import { api } from '../api';

const blankLine = (): LineItem => ({ date: new Date().toISOString().slice(0, 10), description: '', hours: 0, rate: 0 });

export function ProjectStatement(): JSX.Element {
  const { id = '' } = useParams();
  const [project, setProject] = useState<ProjectDetail | null>(null);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [error, setError] = useState<string | null>(null);

  const [invoiceDate, setInvoiceDate] = useState(new Date().toISOString().slice(0, 10));
  const [taxRate, setTaxRate] = useState('0');
  const [lines, setLines] = useState<LineItem[]>([blankLine()]);

  const refresh = useCallback(async (): Promise<void> => {
    setError(null);
    try {
      const [p, inv] = await Promise.all([api.getProject(id), api.getInvoices(id)]);
      setProject(p);
      setInvoices(inv);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [id]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  function updateLine(i: number, patch: Partial<LineItem>): void {
    setLines((ls) => ls.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));
  }

  async function createInvoice(): Promise<void> {
    try {
      await api.createInvoice({ projectId: id, invoiceDate, taxRate: Number(taxRate), lineItems: lines });
      setLines([blankLine()]);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function send(invoiceId: string): Promise<void> {
    try {
      await api.sendInvoice(invoiceId);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (!project) return <div className="container"><Link to="/">← Dashboard</Link>{error && <p className="error">{error}</p>}</div>;

  return (
    <div className="container">
      <div className="topbar">
        <h1>{project.name}</h1>
        <Link to="/">← Dashboard</Link>
      </div>
      {error && <p className="error">{error}</p>}

      <div className="card">
        <h2>Statement</h2>
        <table>
          <thead><tr><th>Date</th><th>Type</th><th>Description</th><th className="right">Amount</th></tr></thead>
          <tbody>
            {project.transactions.map((t, i) => (
              <tr key={`${t.type}-${t.refId}-${i}`}>
                <td>{t.date}</td>
                <td>{t.type}</td>
                <td>{t.description ?? ''}</td>
                <td className="right">${t.amount.toFixed(2)}</td>
              </tr>
            ))}
            {project.transactions.length === 0 && <tr><td colSpan={4} className="muted">No sent invoices or payments yet.</td></tr>}
          </tbody>
        </table>
        <p className="balance right" style={{ marginTop: 12 }}>Balance: ${project.balance.toFixed(2)}</p>
        {project.notToExceedAmount != null && (
          <p className="muted right">Not-to-exceed (display only): ${project.notToExceedAmount.toFixed(2)}</p>
        )}
      </div>

      <div className="card">
        <h2>Invoices</h2>
        <table>
          <thead><tr><th>Date</th><th>Status</th><th className="right">Total</th><th></th></tr></thead>
          <tbody>
            {invoices.map((inv) => (
              <tr key={inv.id}>
                <td>{inv.invoiceDate}</td>
                <td>{inv.status}</td>
                <td className="right">${inv.total.toFixed(2)}</td>
                <td className="right">
                  {inv.status === 'created' && <button onClick={() => send(inv.id)}>Send</button>}
                </td>
              </tr>
            ))}
            {invoices.length === 0 && <tr><td colSpan={4} className="muted">No invoices yet.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h2>New invoice</h2>
        <div className="row">
          <div><label>Invoice date</label><input type="date" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} /></div>
          <div><label>Tax rate</label><input value={taxRate} onChange={(e) => setTaxRate(e.target.value)} /></div>
        </div>
        <table style={{ marginTop: 12 }}>
          <thead><tr><th>Date</th><th>Description</th><th>Hours</th><th>Rate</th></tr></thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i}>
                <td><input type="date" value={l.date} onChange={(e) => updateLine(i, { date: e.target.value })} /></td>
                <td><input value={l.description} onChange={(e) => updateLine(i, { description: e.target.value })} /></td>
                <td><input value={l.hours} onChange={(e) => updateLine(i, { hours: Number(e.target.value) })} /></td>
                <td><input value={l.rate} onChange={(e) => updateLine(i, { rate: Number(e.target.value) })} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div style={{ marginTop: 12 }} className="row">
          <button className="secondary" onClick={() => setLines((ls) => [...ls, blankLine()])}>Add line</button>
          <button onClick={createInvoice} disabled={lines.every((l) => !l.description)}>Create invoice</button>
        </div>
      </div>
    </div>
  );
}
