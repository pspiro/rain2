import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { Invoice, LineItem } from '@rain2/shared';
import { api } from '../api';

const blankLine = (): LineItem => ({ date: new Date().toISOString().slice(0, 10), description: '', hours: 0, rate: 0 });

export function InvoiceDetail(): JSX.Element {
  const { id = '', invoiceId = '' } = useParams();
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // edit state
  const [editing, setEditing] = useState(false);
  const [invoiceDate, setInvoiceDate] = useState('');
  const [taxRate, setTaxRate] = useState('0');
  const [lines, setLines] = useState<LineItem[]>([]);

  const refresh = useCallback(async (): Promise<void> => {
    setError(null);
    try {
      setInvoice(await api.getInvoice(invoiceId));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [invoiceId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  function beginEdit(): void {
    if (!invoice) return;
    setInvoiceDate(invoice.invoiceDate);
    setTaxRate(String(invoice.taxRate));
    setLines(invoice.lineItems.length ? invoice.lineItems.map((l) => ({ ...l })) : [blankLine()]);
    setError(null);
    setEditing(true);
  }

  function updateLine(i: number, patch: Partial<LineItem>): void {
    setLines((ls) => ls.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));
  }
  function removeLine(i: number): void {
    setLines((ls) => (ls.length > 1 ? ls.filter((_, idx) => idx !== i) : ls));
  }

  async function send(): Promise<void> {
    setBusy(true);
    try {
      await api.sendInvoice(invoiceId);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function saveEdit(): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      const usable = lines.filter((l) => l.description.trim());
      await api.updateInvoice({
        invoiceId,
        invoiceDate,
        taxRate: Number(taxRate) || 0,
        lineItems: usable,
      });
      setEditing(false);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  // ---- totals ----
  const editSubtotal = lines.reduce((s, l) => s + l.hours * l.rate, 0);
  const editTax = editSubtotal * (Number(taxRate) || 0);
  const editTotal = editSubtotal + editTax;
  const canSave = lines.some((l) => l.description.trim() && l.hours > 0);

  return (
    <div className="container">
      <div className="topbar">
        <h1>Invoice</h1>
        <Link to={`/projects/${id}`}>← Back to project</Link>
      </div>
      {error && <p className="error">{error}</p>}
      {!invoice ? (
        <p className="muted">Loading…</p>
      ) : editing ? (
        /* ---------------- EDIT MODE ---------------- */
        <div className="card">
          <div className="row">
            <div><label>Invoice date</label><input type="date" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} /></div>
            <div><label>Tax rate (e.g. 0.08)</label><input value={taxRate} onChange={(e) => setTaxRate(e.target.value)} /></div>
          </div>

          <h2 style={{ marginTop: 20 }}>Line items</h2>
          <table>
            <thead><tr><th>Date</th><th>Description</th><th>Hours</th><th>Rate</th><th></th></tr></thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={i}>
                  <td><input type="date" value={l.date} onChange={(e) => updateLine(i, { date: e.target.value })} /></td>
                  <td><input value={l.description} onChange={(e) => updateLine(i, { description: e.target.value })} /></td>
                  <td><input value={l.hours} onChange={(e) => updateLine(i, { hours: Number(e.target.value) })} /></td>
                  <td><input value={l.rate} onChange={(e) => updateLine(i, { rate: Number(e.target.value) })} /></td>
                  <td className="right">
                    <button className="secondary" onClick={() => removeLine(i)} disabled={lines.length === 1}>✕</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div style={{ marginTop: 12 }}>
            <button className="secondary" onClick={() => setLines((ls) => [...ls, blankLine()])}>Add line</button>
          </div>

          <dl className="kv" style={{ marginTop: 16 }}>
            <dt>Subtotal</dt><dd>${editSubtotal.toFixed(2)}</dd>
            <dt>Tax</dt><dd>${editTax.toFixed(2)}</dd>
            <dt>Total</dt><dd className="balance">${editTotal.toFixed(2)}</dd>
          </dl>

          {invoice.status === 'sent' && (
            <p className="muted">This invoice is already sent — saving will re-send the corrected invoice.</p>
          )}

          <div className="btn-row">
            <button onClick={saveEdit} disabled={!canSave || busy}>Save changes</button>
            <button className="secondary" onClick={() => setEditing(false)} disabled={busy}>Cancel</button>
          </div>
        </div>
      ) : (
        /* ---------------- VIEW MODE ---------------- */
        <div className="card">
          <dl className="kv">
            <dt>Invoice date</dt><dd>{invoice.invoiceDate}</dd>
            <dt>Status</dt><dd>{invoice.status}</dd>
            <dt>Tax rate</dt><dd>{(invoice.taxRate * 100).toFixed(2)}%</dd>
          </dl>

          <h2 style={{ marginTop: 20 }}>Line items</h2>
          <table>
            <thead><tr><th>Date</th><th>Description</th><th className="right">Hours</th><th className="right">Rate</th><th className="right">Amount</th></tr></thead>
            <tbody>
              {invoice.lineItems.map((l, i) => (
                <tr key={i}>
                  <td>{l.date}</td>
                  <td>{l.description}</td>
                  <td className="right">{l.hours}</td>
                  <td className="right">${l.rate.toFixed(2)}</td>
                  <td className="right">${(l.hours * l.rate).toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <dl className="kv" style={{ marginTop: 16 }}>
            <dt>Subtotal</dt><dd>${invoice.subtotal.toFixed(2)}</dd>
            <dt>Tax</dt><dd>${(invoice.total - invoice.subtotal).toFixed(2)}</dd>
            <dt>Total</dt><dd className="balance">${invoice.total.toFixed(2)}</dd>
          </dl>

          <div className="btn-row">
            <button className="secondary" onClick={beginEdit} disabled={busy}>Edit invoice</button>
            {invoice.status === 'created' && (
              <button onClick={send} disabled={busy}>Send invoice</button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
