import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { PaymentMethod } from '@rain2/shared';
import { api } from '../api';

export function NewPayment(): JSX.Element {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('manual');
  const [receivedAt, setReceivedAt] = useState(new Date().toISOString().slice(0, 10));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const amountNum = Number(amount);
  const canSave = amountNum > 0;

  async function save(): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      await api.createPayment({ projectId: id, amount: amountNum, method, receivedAt });
      navigate(`/projects/${id}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="container">
      <div className="topbar">
        <h1>Add manual payment</h1>
        <Link to={`/projects/${id}`}>← Back to project</Link>
      </div>
      {error && <p className="error">{error}</p>}

      <div className="card">
        <p className="muted" style={{ marginTop: 0 }}>
          Record a payment made offline (cash, bank transfer, etc.). It credits the project balance
          just like an online payment.
        </p>
        <div className="row">
          <div style={{ flex: 1 }}><label>Amount ($)</label><input value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" /></div>
          <div style={{ flex: 1 }}>
            <label>Method</label>
            <select value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
              <option value="manual">Manual / offline</option>
              <option value="card">Card</option>
              <option value="crypto">Crypto</option>
            </select>
          </div>
          <div style={{ flex: 1 }}><label>Received on</label><input type="date" value={receivedAt} onChange={(e) => setReceivedAt(e.target.value)} /></div>
        </div>
        <div className="btn-row">
          <button onClick={save} disabled={!canSave || busy}>Record payment</button>
        </div>
      </div>
    </div>
  );
}
