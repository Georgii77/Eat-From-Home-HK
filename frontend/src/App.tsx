import { useState, type FormEvent } from 'react';

type User = { name: string; email: string; role: string };
type Food = { name: string; price: number };

export default function App() {
  const [registering, setRegistering] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [token, setToken] = useState('');
  const [user, setUser] = useState<User | null>(null);
  const [menu, setMenu] = useState<Food[]>([]);
  const [messages, setMessages] = useState<string[]>([]);

  // this is basically a helper function for the backend requests and error handling (message lists if bad requests).
  async function request(path: string, method = 'GET', data?: object) {
    try {
      const response = await fetch('http://localhost:3001/api' + path, {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: data ? JSON.stringify(data) : undefined,
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setMessages(old => [...old, method + ' ' + path + ' - OK']);  //the messgaes to be appeared 
      return result;
    } catch (error) {
      setMessages(old => [...old, method + ' ' + path + ' - ' + (error as Error).message]);
      throw error;
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    try {
      if (registering) {
        await request('/register', 'POST', { name, email, password });
        setRegistering(false);
        setMessages(old => [...old, 'Account created. Please log in.']);
      } else {
        const result = await request('/login', 'POST', { email, password });
        setToken(result.token);
        setUser(result.user);
        setName(result.user.name);
      }
    } catch {}
  }

  async function browse() {
    try { setMenu(await request('/menu')); } catch {}
  }

  async function saveName() {
    try { setUser(await request('/profile', 'PUT', { name })); } catch {}
  }

  async function logout() {
    try { await request('/logout', 'POST'); } catch {}
    setToken(''); setUser(null); setMenu([]);
  }

  return <main style={{ maxWidth: 520, margin: '40px auto', fontFamily: 'Arial', lineHeight: 1.7 }}>
    <h1>LeChef - REG</h1>
    {!user ? <section>
      <button onClick={() => setRegistering(false)}>Log in</button>{' '}
      <button onClick={() => setRegistering(true)}>Register</button>
      <h2>{registering ? 'Create customer account' : 'Log in'}</h2>
      <form onSubmit={submit}>
        {registering && <p>Name: <input value={name} onChange={e => setName(e.target.value)} required /></p>}
        <p>Email: <input type="email" value={email} onChange={e => setEmail(e.target.value)} required /></p>
        <p>Password: <input type="password" value={password} onChange={e => setPassword(e.target.value)} required /></p>
        <button type="submit">{registering ? 'Register' : 'Log in'}</button>
      </form>
      <p>Sample login: customer@lechef.test / password123</p>
    </section> : <section>
      <h2>My profile</h2>
      <p>Email: {user.email}</p>
      <p>Role: {user.role}</p>
      <p>Name: <input value={name} onChange={e => setName(e.target.value)} />{' '}
        <button onClick={saveName}>Save</button></p>
      <button onClick={browse}>Browse menu</button>{' '}
      <button onClick={logout}>Log out</button>
      <ul>{menu.map(food => <li key={food.name}>{food.name} - ${food.price}</li>)}</ul>
    </section>}
    <h3>Command log</h3>
    <pre style={{ background: '#eee', padding: 12, whiteSpace: 'pre-wrap' }}>
      {messages.length ? messages.join('\n') : 'No commands yet.'}
    </pre>
  </main>;
}