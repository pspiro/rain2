import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { Payment } from '@rain2/shared';
import { api } from '../api';

export function PaymentDetail(): JSX.Element {
  const { id = '', paymentId = '' } = useParams();
  const [payment, setPayment] = useState<Payment | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        setPayment(await api.getPayment(paymentId));
      } catch (e) {
        setError((e as Error).message);
      }
    })();
  }, [paymentId]);

  return (
    <div className="container">
      <div className="topbar">
        <h1>Payment</h1>
        <Link to={`/projects/${id}`}>← Back to project</Link>
      </div>
      {error && <p className="error">{error}</p>}
      {!payment ? (
        <p className="muted">Loading…</p>
      ) : (
        <div className="card">
          <dl className="kv">
            <dt>Amount</dt><dd className="balance">${payment.amount.toFixed(2)} {payment.currency}</dd>
            <dt>Received on</dt><dd>{payment.receivedAt.slice(0, 10)}</dd>
            <dt>Method</dt><dd>{payment.method}</dd>
            <dt>Provider</dt><dd>{payment.provider}</dd>
            {payment.txHash && (<><dt>Tx hash</dt><dd className="key">{payment.txHash}</dd></>)}
            <dt>Reference</dt><dd className="key">{payment.providerEventId}</dd>
          </dl>
        </div>
      )}
    </div>
  );
}
