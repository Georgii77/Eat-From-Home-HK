
import { useState, type FormEvent } from 'react';

type User = {
  name: string;
  email: string;
  role: string;
};

type Food = {
  name: string;
  price: number;
};

type DashboardView = 'profile' | 'menu' | 'orders';

export default function App() {
  const [registering, setRegistering] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [token, setToken] = useState('');
  const [user, setUser] = useState<User | null>(null);
  const [menu, setMenu] = useState<Food[]>([]);
  const [messages, setMessages] = useState<string[]>([]);

  // Member 6: Dashboard navigation
  const [activeView, setActiveView] =
    useState<DashboardView>('profile');

  const [loadingMenu, setLoadingMenu] = useState(false);

  // API request handling and command/error logging
  async function request(
    path: string,
    method = 'GET',
    data?: object
  ) {
    try {
      const response = await fetch(
        'http://localhost:3001/api' + path,
        {
          method,
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + token,
          },
          body: data ? JSON.stringify(data) : undefined,
        }
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || 'Request failed');
      }

      setMessages(old => [
        ...old,
        method + ' ' + path + ' - OK',
      ]);

      return result;
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Unknown error';

      setMessages(old => [
        ...old,
        method + ' ' + path + ' - ERROR: ' + message,
      ]);

      throw error;
    }
  }

  // Member 2: Registration and Login
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    try {
      if (registering) {
        await request('/register', 'POST', {
          name,
          email,
          password,
        });

        setRegistering(false);
        setPassword('');

        setMessages(old => [
          ...old,
          'Account created. Please log in.',
        ]);
      } else {
        const result = await request('/login', 'POST', {
          email,
          password,
        });

        setToken(result.token);
        setUser(result.user);
        setName(result.user.name);
        setPassword('');

        // Member 6: Open dashboard after login
        setActiveView('profile');
      }
    } catch {
      // Errors are recorded in the command console
    }
  }

  // Member 6: Load menu from backend
  async function browse() {
    setLoadingMenu(true);

    try {
      const result = await request('/menu');
      setMenu(result);
    } catch {
      setMenu([]);
    } finally {
      setLoadingMenu(false);
    }
  }

  // Member 2: Profile editing
  async function saveName() {
    try {
      const updated = await request('/profile', 'PUT', {
        name,
      });

      setUser(updated);
      setName(updated.name);
    } catch {
      // Error already logged
    }
  }

  // Member 2: Logout
  async function logout() {
    try {
      await request('/logout', 'POST');
    } catch {
      // Clear local session even if backend request fails
    }

    setToken('');
    setUser(null);
    setMenu([]);
    setName('');
    setPassword('');
    setActiveView('profile');
  }

  // Member 6: Dashboard navigation
  function navigate(view: DashboardView) {
    setActiveView(view);

    if (view === 'menu') {
      void browse();
    }
  }

  return (
    <main
      style={{
        maxWidth: 900,
        margin: '40px auto',
        padding: 20,
        fontFamily: 'Arial, sans-serif',
        lineHeight: 1.7,
      }}
    >
      <h1>LeChef - Eat From Home</h1>

      {!user ? (
        <section>
          <div style={{ display: 'flex', gap: 10 }}>
            <button onClick={() => setRegistering(false)}>
              Log in
            </button>

            <button onClick={() => setRegistering(true)}>
              Register
            </button>
          </div>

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
                  onChange={e => setName(e.target.value)}
                  required
                />
              </p>
            )}

            <p>
              Email:{' '}
              <input
                type="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                required
              />
            </p>

            <p>
              Password:{' '}
              <input
                type="password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                required
              />
            </p>

            <button type="submit">
              {registering ? 'Register' : 'Log in'}
            </button>
          </form>

          <p>
            Sample login:
            customer@lechef.com / pass12345
          </p>
        </section>
      ) : (
        <section>
          {/* Member 6: Dashboard Header */}
          <div
            style={{
              background: '#f5f5f5',
              padding: 20,
              borderRadius: 8,
              marginBottom: 20,
            }}
          >
            <h2>Welcome, {user.name}!</h2>

            <p>
              Logged in as: <strong>{user.role}</strong>
            </p>
          </div>

          {/* Member 6: Dashboard Navigation */}
          <nav
            style={{
              display: 'flex',
              gap: 10,
              flexWrap: 'wrap',
              marginBottom: 20,
            }}
          >
            <button onClick={() => navigate('profile')}>
              My Profile
            </button>

            <button onClick={() => navigate('menu')}>
              Browse Menu
            </button>

            <button onClick={() => navigate('orders')}>
              Orders
            </button>

            <button onClick={logout}>
              Log out
            </button>
          </nav>

          {/* Profile View */}
          {activeView === 'profile' && (
            <section
              style={{
                border: '1px solid #ddd',
                padding: 20,
                borderRadius: 8,
              }}
            >
              <h3>My Profile</h3>

              <p>
                <strong>Email:</strong> {user.email}
              </p>

              <p>
                <strong>Role:</strong> {user.role}
              </p>

              <p>
                <strong>Name:</strong>{' '}
                <input
                  value={name}
                  onChange={e => setName(e.target.value)}
                />{' '}
                <button onClick={saveName}>
                  Save
                </button>
              </p>
            </section>
          )}

          {/* Member 6: Menu View */}
          {activeView === 'menu' && (
            <section
              style={{
                border: '1px solid #ddd',
                padding: 20,
                borderRadius: 8,
              }}
            >
              <h3>Restaurant Menu</h3>

              <button
                onClick={() => void browse()}
                disabled={loadingMenu}
              >
                {loadingMenu
                  ? 'Loading...'
                  : 'Refresh Menu'}
              </button>

              {menu.length === 0 ? (
                <p>No menu items available.</p>
              ) : (
                <ul>
                  {menu.map((food, index) => (
                    <li key={index}>
                      {food.name} - ${food.price}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {/* Member 6: Orders View */}
          {activeView === 'orders' && (
            <section
              style={{
                border: '1px solid #ddd',
                padding: 20,
                borderRadius: 8,
              }}
            >
              <h3>Order Management</h3>

              <p>
                This section will display customer orders
                and restaurant order management.
              </p>

              <p>
                Next integration: Place Order,
                Accept/Reject, Preparing and Ready.
              </p>
            </section>
          )}
        </section>
      )}

      {/* Member 6: Command and Error Console */}
      <section style={{ marginTop: 30 }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <h3>Command / Error Console</h3>

          <button onClick={() => setMessages([])}>
            Clear Console
          </button>
        </div>

        <pre
          style={{
            background: '#111',
            color: '#fff',
            padding: 15,
            borderRadius: 8,
            minHeight: 120,
            maxHeight: 280,
            overflowY: 'auto',
            whiteSpace: 'pre-wrap',
          }}
        >
          {messages.length
            ? messages.join('\n')
            : 'No commands yet.'}
        </pre>
      </section>
    </main>
  );
}
