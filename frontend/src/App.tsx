import { useState, type FormEvent } from 'react';
import Dashboard from './Dashboard';
import { regApi } from './api';
import type { LogEntry, User } from './types';

export default function App() {
  const [registering, setRegistering] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [token, setToken] = useState('');
  const [user, setUser] = useState<User | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);

  function addLog(entry: LogEntry) {
    setLogs((old) => [...old, entry]);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();

    try {
      if (registering) {
        await regApi.register(
          name,
          email,
          password,
          addLog,
        );

        setRegistering(false);
        setPassword('');

        addLog({
          time: new Date().toLocaleTimeString(),
          text: 'Account created. Please log in.',
          kind: 'info',
        });
      } else {
        const result = await regApi.login(
          email,
          password,
          addLog,
        );

        setToken(result.token);
        setUser(result.user);
        setName(result.user.name);
        setPassword('');
      }
    } catch {}
  }

  function handleLogout() {
    setToken('');
    setUser(null);
    setName('');
    setPassword('');
    setLogs([]);
  }

  if (user && token) {
    return (
      <Dashboard
        token={token}
        user={user}
        onLogout={handleLogout}
      />
    );
  }

  return (
    <main
      style={{
        maxWidth: 520,
        margin: '40px auto',
        padding: 20,
        fontFamily: 'Arial, sans-serif',
        lineHeight: 1.6,
      }}
    >
      <h1>Eat From Home</h1>

      <div
        style={{
          display: 'flex',
          gap: 8,
          marginBottom: 20,
        }}
      >
        <button
          onClick={() => setRegistering(false)}
        >
          Log in
        </button>

        <button
          onClick={() => setRegistering(true)}
        >
          Register
        </button>
      </div>

      <section
        style={{
          border: '1px solid #ddd',
          borderRadius: 8,
          padding: 18,
        }}
      >
        <h2>
          {registering
            ? 'Create customer account'
            : 'Log in'}
        </h2>

        <form onSubmit={submit}>
          {registering && (
            <p>
              Name:{' '}
              <input
                value={name}
                onChange={(event) =>
                  setName(event.target.value)
                }
                required
              />
            </p>
          )}

          <p>
            Email:{' '}
            <input
              type="email"
              value={email}
              onChange={(event) =>
                setEmail(event.target.value)
              }
              required
            />
          </p>

          <p>
            Password:{' '}
            <input
              type="password"
              value={password}
              onChange={(event) =>
                setPassword(event.target.value)
              }
              required
            />
          </p>

          <button type="submit">
            {registering
              ? 'Register'
              : 'Log in'}
          </button>
        </form>

        {!registering && (
          <p style={{ marginTop: 18 }}>
            Sample login:
            <br />
            customer@lechef.com
            <br />
            pass12345
          </p>
        )}
      </section>

      <section style={{ marginTop: 24 }}>
        <h3>Login / Registration Log</h3>

        <pre
          style={{
            background: '#eee',
            padding: 12,
            whiteSpace: 'pre-wrap',
            borderRadius: 6,
          }}
        >
          {logs.length === 0
            ? 'No commands yet.'
            : logs
                .map(
                  (log) =>
                    `[${log.time}] ${log.kind.toUpperCase()} - ${log.text}`,
                )
                .join('\n')}
        </pre>
      </section>
    </main>
  );
}
