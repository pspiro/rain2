import { Navigate, Route, Routes } from 'react-router-dom';
import { getKey } from './auth';
import { Connect } from './pages/Connect';
import { Dashboard } from './pages/Dashboard';
import { ProjectStatement } from './pages/ProjectStatement';
import { NewInvoice } from './pages/NewInvoice';
import { NewPayment } from './pages/NewPayment';
import { InvoiceDetail } from './pages/InvoiceDetail';
import { PaymentDetail } from './pages/PaymentDetail';
import { PayPage } from './pages/PayPage';
import { PayComplete } from './pages/PayComplete';

function RequireKey({ children }: { children: JSX.Element }): JSX.Element {
  return getKey() ? children : <Navigate to="/connect" replace />;
}

export function App(): JSX.Element {
  return (
    <Routes>
      <Route path="/connect" element={<Connect />} />
      <Route path="/" element={<RequireKey><Dashboard /></RequireKey>} />
      <Route path="/projects/:id" element={<RequireKey><ProjectStatement /></RequireKey>} />
      <Route path="/projects/:id/invoices/new" element={<RequireKey><NewInvoice /></RequireKey>} />
      <Route path="/projects/:id/invoices/:invoiceId" element={<RequireKey><InvoiceDetail /></RequireKey>} />
      <Route path="/projects/:id/payments/new" element={<RequireKey><NewPayment /></RequireKey>} />
      <Route path="/projects/:id/payments/:paymentId" element={<RequireKey><PaymentDetail /></RequireKey>} />
      <Route path="/pay/complete" element={<PayComplete />} />
      <Route path="/pay/:projectId" element={<PayPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
