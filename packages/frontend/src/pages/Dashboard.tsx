import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { Client, Project } from '@rain2/shared';
import { api } from '../api';
import { clearKey } from '../auth';

export function Dashboard(): JSX.Element {
  const navigate = useNavigate();
  const [clients, setClients] = useState<Client[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [error, setError] = useState<string | null>(null);

  // client form
  const [cName, setCName] = useState('');
  const [cEmail, setCEmail] = useState('');
  const [clientKey, setClientKey] = useState<string | null>(null);

  // project form
  const [pClientId, setPClientId] = useState('');
  const [pName, setPName] = useState('');
  const [pDescription, setPDescription] = useState('');
  const [pNte, setPNte] = useState('');

  async function refresh(): Promise<void> {
    setError(null);
    try {
      const [cs, ps] = await Promise.all([api.getClients(), api.getProjects()]);
      setClients(cs);
      setProjects(ps);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function addClient(): Promise<void> {
    try {
      const res = await api.createClient(cName, cEmail);
      setClientKey(res.apiKey);
      setCName('');
      setCEmail('');
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function addProject(): Promise<void> {
    try {
      await api.createProject({
        clientId: pClientId,
        name: pName,
        description: pDescription.trim() || undefined,
        notToExceedAmount: pNte ? Number(pNte) : undefined,
      });
      setPName('');
      setPDescription('');
      setPNte('');
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function disconnect(): void {
    clearKey();
    navigate('/connect');
  }

  return (
    <div className="container">
      <div className="topbar">
        <h1>Dashboard</h1>
        <button className="secondary" onClick={disconnect}>Disconnect</button>
      </div>
      {error && <p className="error">{error}</p>}

      <div className="card">
        <h2>Clients</h2>
        <table>
          <thead><tr><th>Name</th><th>Email</th></tr></thead>
          <tbody>
            {clients.map((c) => (<tr key={c.id}><td>{c.name}</td><td>{c.email}</td></tr>))}
            {clients.length === 0 && <tr><td colSpan={2} className="muted">No clients yet.</td></tr>}
          </tbody>
        </table>
        <div className="row" style={{ marginTop: 12 }}>
          <div style={{ flex: 1 }}><label>Name</label><input value={cName} onChange={(e) => setCName(e.target.value)} /></div>
          <div style={{ flex: 1 }}><label>Email</label><input value={cEmail} onChange={(e) => setCEmail(e.target.value)} /></div>
          <button onClick={addClient} disabled={!cName || !cEmail}>Add client</button>
        </div>
        {clientKey && (
          <div style={{ marginTop: 12 }}>
            <p className="muted">Client API key (shown once — give it to the client for their portal):</p>
            <div className="key">{clientKey}</div>
          </div>
        )}
      </div>

      <div className="card">
        <h2>New project</h2>
        <div className="row">
          <div style={{ flex: 1 }}>
            <label>Client</label>
            <select value={pClientId} onChange={(e) => setPClientId(e.target.value)}>
              <option value="">Select…</option>
              {clients.map((c) => (<option key={c.id} value={c.id}>{c.name}</option>))}
            </select>
          </div>
          <div style={{ flex: 1 }}><label>Project name</label><input value={pName} onChange={(e) => setPName(e.target.value)} /></div>
          <div style={{ flex: 2 }}><label>Description (optional)</label><input value={pDescription} onChange={(e) => setPDescription(e.target.value)} /></div>
          <div style={{ flex: 1 }}><label>Not-to-exceed (optional)</label><input value={pNte} onChange={(e) => setPNte(e.target.value)} /></div>
          <button onClick={addProject} disabled={!pClientId || !pName}>Create</button>
        </div>
      </div>

      <div className="card">
        <h2>Projects</h2>
        <table>
          <thead><tr><th>Name</th><th className="right">Balance</th></tr></thead>
          <tbody>
            {projects.map((p) => (
              <tr key={p.id}>
                <td><Link to={`/projects/${p.id}`}>{p.name}</Link></td>
                <td className="right">${p.balance.toFixed(2)}</td>
              </tr>
            ))}
            {projects.length === 0 && <tr><td colSpan={2} className="muted">No projects yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
