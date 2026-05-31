import { Navigate, Route, Routes } from 'react-router-dom';
import { getKey } from './auth';
import { Connect } from './pages/Connect';
import { Dashboard } from './pages/Dashboard';
import { ProjectStatement } from './pages/ProjectStatement';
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
      <Route path="/pay/complete" element={<PayComplete />} />
      <Route path="/pay/:projectId" element={<PayPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
