import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { LineItem } from '@rain2/shared';
import { api } from '../api';

const blankLine = (): LineItem => ({ date: new Date().toISOString().slice(0, 10), description: '', hours: 0, rate: 0 });

export function NewInvoice(): JSX.Element {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const [invoiceDate, setInvoiceDate] = useState(new Date().toISOString().slice(0, 10));
  const [taxRate, setTaxRate] = useState('0');
  const [lines, setLines] = useState<LineItem[]>([blankLine()]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function updateLine(i: number, patch: Partial<LineItem>): void {
    setLines((ls) => ls.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));
  }
  function removeLine(i: number): void {
    setLines((ls) => (ls.length > 1 ? ls.filter((_, idx) => idx !== i) : ls));
  }

  const subtotal = lines.reduce((s, l) => s + l.hours * l.rate, 0);
  const total = subtotal * (1 + (Number(taxRate) || 0));
  const canSave = lines.some((l) => l.description.trim() && l.hours > 0);

  async function save(thenSend: boolean): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      const usable = lines.filter((l) => l.description.trim());
      const inv = await api.createInvoice({ projectId: id, invoiceDate, taxRate: Number(taxRate) || 0, lineItems: usable });
      if (thenSend) await api.sendInvoice(inv.id);
      navigate(`/projects/${id}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="container">
      <div className="topbar">
        <h1>New invoice</h1>
        <Link to={`/projects/${id}`}>← Back to project</Link>
      </div>
      {error && <p className="error">{error}</p>}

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
          <dt>Subtotal</dt><dd>${subtotal.toFixed(2)}</dd>
          <dt>Total (incl. tax)</dt><dd className="balance">${total.toFixed(2)}</dd>
        </dl>

        <div className="btn-row">
          <button onClick={() => save(true)} disabled={!canSave || busy}>Create &amp; send</button>
          <button className="secondary" onClick={() => save(false)} disabled={!canSave || busy}>Save as draft</button>
        </div>
      </div>
    </div>
  );
}
