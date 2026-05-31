import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import type { ProjectPaySummary, CheckoutMethod } from '@rain2/shared';
import { api } from '../api';

export function PayPage(): JSX.Element {
  const { projectId = '' } = useParams();
  const [summary, setSummary] = useState<ProjectPaySummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.getPaySummary(projectId).then(setSummary).catch((e) => setError((e as Error).message));
  }, [projectId]);

  async function pay(method: CheckoutMethod): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      const { checkoutUrl } = await api.checkout(projectId, method);
      window.location.href = checkoutUrl;
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="container">
      <div className="card">
        <h1>Pay</h1>
        {error && <p className="error">{error}</p>}
        {summary && (
          <>
            <h2>{summary.name}</h2>
            <p className="balance">Amount owed: ${summary.amountOwed.toFixed(2)}</p>
            <div className="row" style={{ marginTop: 16 }}>
              <button onClick={() => pay('card')} disabled={busy || summary.amountOwed <= 0}>Pay with card</button>
              <button onClick={() => pay('crypto')} disabled={busy || summary.amountOwed <= 0}>Pay with crypto</button>
            </div>
            {summary.amountOwed <= 0 && <p className="muted">Nothing is currently owed.</p>}
          </>
        )}
      </div>
    </div>
  );
}
