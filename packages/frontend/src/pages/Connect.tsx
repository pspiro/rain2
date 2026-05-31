import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { setKey } from '../auth';

export function Connect(): JSX.Element {
  const navigate = useNavigate();
  const [key, setKeyInput] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [newKey, setNewKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function connect(): void {
    if (!key.trim()) return;
    setKey(key.trim());
    navigate('/');
  }

  async function create(): Promise<void> {
    setError(null);
    try {
      const res = await api.createFreelancer(name, email);
      setNewKey(res.apiKey);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <div className="container">
      <h1>Connect</h1>

      <div className="card">
        <h2>Paste your API key</h2>
        <p className="muted">Your freelancer API key is your only credential. It is stored in this browser.</p>
        <label>API key</label>
        <input value={key} onChange={(e) => setKeyInput(e.target.value)} placeholder="x-api-key" />
        <div style={{ marginTop: 12 }}>
          <button onClick={connect} disabled={!key.trim()}>Connect</button>
        </div>
      </div>

      <div className="card">
        <h2>New here? Create a freelancer</h2>
        <label>Name</label>
        <input value={name} onChange={(e) => setName(e.target.value)} />
        <label>Email</label>
        <input value={email} onChange={(e) => setEmail(e.target.value)} />
        <div style={{ marginTop: 12 }}>
          <button onClick={create} disabled={!name || !email}>Create freelancer</button>
        </div>
        {error && <p className="error">{error}</p>}
        {newKey && (
          <div style={{ marginTop: 12 }}>
            <p className="muted">Your API key is shown once — copy it now:</p>
            <div className="key">{newKey}</div>
            <div style={{ marginTop: 12 }}>
              <button onClick={() => { setKey(newKey); navigate('/'); }}>Connect with this key</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
