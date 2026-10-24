
import { useState, type FormEvent } from 'react';

type User = {
  name: string;
  email: string;
  role: string;
};

type MenuItem = {
  id: string;
  name: string;
  price: number;
  status: 'available' | 'sold_out';
  restaurantId: string;
  restaurantName: string;
};

type ManagedMenuItem = {
  id: string;
  name: string;
  price: number;
  status: 'available' | 'sold_out';
};

type Restaurant = {
  id: string;
  name: string;
  status: 'open' | 'paused' | 'closed';
  staffEmails: string[];
  menu: ManagedMenuItem[];
};

type OrderStatus =
  | 'placed'
  | 'accepted'
  | 'rejected'
  | 'preparing'
  | 'ready'
  | 'cancelled';

type Order = {
  id: number;
  status: OrderStatus;
  restaurantName: string;
  itemName: string;
  total: number;
  queuePosition: number | null;
};

type QueueSummary = {
  restaurantId: string;
  restaurantName: string;
  queueLength: number;
  queue: Array<{
    position: number;
    orderId: number;
  }>;
  preparing: number[];
  ready: number[];
};

type View = 'profile' | 'menu' | 'orders' | 'queue' | 'manage';

const box = {
  border: '1px solid #ddd',
  borderRadius: 8,
  padding: 16,
  marginBottom: 16,
};

export default function App() {
  const [registering, setRegistering] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [token, setToken] = useState('');
  const [user, setUser] = useState<User | null>(null);

  // Member 6: Dashboard state
  const [activeView, setActiveView] = useState<View>('profile');
  const [menu, setMenu] = useState<MenuItem[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [queues, setQueues] = useState<QueueSummary[]>([]);
  const [messages, setMessages] = useState<string[]>([]);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [selectedRestaurantId, setSelectedRestaurantId] = useState('');
  const [selectedItemId, setSelectedItemId] = useState('');
  const [itemName, setItemName] = useState('');
  const [itemPrice, setItemPrice] = useState('');
  const [newItemName, setNewItemName] = useState('');
  const [newItemPrice, setNewItemPrice] = useState('');
  const selectedRestaurant = restaurants.find(restaurant => restaurant.id === selectedRestaurantId);
  const selectedItem = selectedRestaurant?.menu.find(item => item.id === selectedItemId);

  // Member 6: API integration and command/error logging
  async function request<T>(
    path: string,
    method = 'GET',
    data?: unknown
  ): Promise<T> {
    setMessages(old => [...old, `${method} ${path}`]);

    try {
      const response = await fetch(
        'http://localhost:3001/api' + path,
        {
          method,
          headers: {
            'Content-Type': 'application/json',
            ...(token
              ? { Authorization: `Bearer ${token}` }
              : {}),
          },
          body:
            data === undefined
              ? undefined
              : JSON.stringify(data),
        }
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.error || `HTTP ${response.status}`
        );
      }

      setMessages(old => [
        ...old,
        `${method} ${path} - OK (${response.status})`,
      ]);

      return result as T;
    } catch (error) {
      const text =
        error instanceof Error
          ? error.message
          : 'Unknown error';

      setMessages(old => [
        ...old,
        `${method} ${path} - ERROR: ${text}`,
      ]);

      throw error;
    }
  }

  // Member 6: Handle loading and errors
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setNotice('');

    try {
      await action();
    } catch (error) {
      setNotice(
        error instanceof Error
          ? error.message
          : 'Unexpected error'
      );
    } finally {
      setBusy(false);
    }
  }

  // REG: Registration and login
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    void run(async () => {
      if (registering) {
        await request<User>('/register', 'POST', {
          name,
          email,
          password,
        });

        setRegistering(false);
        setPassword('');
        setNotice('Account created. Please log in.');
      } else {
        const result = await request<{
          token: string;
          user: User;
        }>('/login', 'POST', {
          email,
          password,
        });

        setToken(result.token);
        setUser(result.user);
        setName(result.user.name);
        setPassword('');
        setActiveView('profile');
        setNotice('Logged in.');
      }
    });
  }

  // REG: Update profile
  function saveName() {
    void run(async () => {
      const updated = await request<User>(
        '/profile',
        'PUT',
        { name }
      );

      setUser(updated);
      setName(updated.name);
      setNotice('Profile updated.');
    });
  }

  // Member 6: Browse restaurant menu
  function browseMenu() {
    void run(async () => {
      const result = await request<MenuItem[]>('/menu');

      setMenu(result);
      setNotice(`Loaded ${result.length} menu items.`);
    });
  }

  // Member 6: Load orders
  function loadOrders() {
    void run(async () => {
      const result = await request<Order[]>('/orders');

      setOrders(result);
      setNotice(`Loaded ${result.length} orders.`);
    });
  }

  // Member 6: Preparation queue integration
  function loadQueue() {
    void run(async () => {
      const result =
        await request<QueueSummary[]>('/queue');

      setQueues(result);
      setNotice('Preparation queue updated.');
    });
  }

  // Member 3: Restaurant management
  function loadRestaurants() {
    void run(async () => {
      const result = await request<Restaurant[]>('/restaurants');
      const manageable = user?.role === 'operator'
        ? result
        : result.filter(restaurant => restaurant.staffEmails.includes(user?.email.toLowerCase() ?? '')).slice(0, 1);
      setRestaurants(manageable);
      setSelectedRestaurantId(current =>
        manageable.some(restaurant => restaurant.id === current) ? current : manageable[0]?.id ?? '',
      );
      setSelectedItemId('');
      setNotice(
        manageable.length
          ? `Loaded ${manageable.length} restaurant(s) to manage.`
          : 'No restaurant assigned to this account.',
      );
    });
  }

  async function refreshRestaurants() {
    const result = await request<Restaurant[]>('/restaurants');
    const manageable = user?.role === 'operator'
      ? result
      : result.filter(restaurant => restaurant.staffEmails.includes(user?.email.toLowerCase() ?? '')).slice(0, 1);
    setRestaurants(manageable);
  }

  function saveMenuItem(event: FormEvent) {
    event.preventDefault();
    if (!selectedRestaurant || !selectedItem) return;
    void run(async () => {
      await request(`/restaurants/${selectedRestaurant.id}/menu/${selectedItem.id}`, 'PUT', {
        name: itemName,
        price: Number(itemPrice),
      });
      await refreshRestaurants();
      setNotice('Menu item saved.');
    });
  }

  function addMenuItem(event: FormEvent) {
    event.preventDefault();
    if (!selectedRestaurant) return;
    void run(async () => {
      await request(`/restaurants/${selectedRestaurant.id}/menu`, 'POST', {
        name: newItemName,
        price: Number(newItemPrice),
      });
      setNewItemName('');
      setNewItemPrice('');
      await refreshRestaurants();
      setNotice('Menu item added.');
    });
  }

  function toggleSoldOut(item: ManagedMenuItem) {
    if (!selectedRestaurant) return;
    void run(async () => {
      await request(`/restaurants/${selectedRestaurant.id}/menu/${item.id}/status`, 'PUT', {
        status: item.status === 'available' ? 'sold_out' : 'available',
      });
      await refreshRestaurants();
      setNotice(`Marked ${item.name} ${item.status === 'available' ? 'sold out' : 'available'}.`);
    });
  }

  function changeRestaurantStatus(status: Restaurant['status']) {
    if (!selectedRestaurant) return;
    void run(async () => {
      await request(`/restaurants/${selectedRestaurant.id}/status`, 'PUT', { status });
      await refreshRestaurants();
      setNotice(`Restaurant status set to ${status}.`);
    });
  }

  // Member 6: Customer places an order
  function placeOrder(item: MenuItem) {
    void run(async () => {
      const created = await request<Order>(
        '/orders',
        'POST',
        {
          restaurantId: item.restaurantId,
          items: [
            {
              itemId: item.id,
              quantity: 1,
            },
          ],
        }
      );

      setOrders(old => [
        created,
        ...old.filter(order => order.id !== created.id),
      ]);

      setNotice(
        `Order #${created.id} placed. Restaurant staff can now accept or reject it.`
      );
    });
  }

  // Member 6: Order status integration
  function changeStatus(
    order: Order,
    status: OrderStatus
  ) {
    void run(async () => {
      const updated = await request<Order>(
        `/orders/${order.id}/status`,
        'PUT',
        { status }
      );

      setOrders(old =>
        old.map(value =>
          value.id === order.id ? updated : value
        )
      );

      setNotice(
        `Order #${order.id} changed to ${status}.`
      );
    });
  }

  // REG: Logout
  function logout() {
    void run(async () => {
      try {
        await request('/logout', 'POST');
      } finally {
        setToken('');
        setUser(null);
        setName('');
        setPassword('');
        setMenu([]);
        setOrders([]);
        setQueues([]);
        setRestaurants([]);
        setSelectedRestaurantId('');
        setSelectedItemId('');
        setActiveView('profile');
      }
    });
  }

  // Member 6: Dashboard navigation
  function navigate(view: View) {
    setActiveView(view);

    if (view === 'menu') {
      browseMenu();
    }

    if (view === 'orders') {
      loadOrders();
    }

    if (view === 'queue') {
      loadQueue();
    }

    if (view === 'manage') {
      loadRestaurants();
    }
  }

  return (
    <main
      style={{
        maxWidth: 850,
        margin: '30px auto',
        padding: 20,
        fontFamily: 'Arial, sans-serif',
        lineHeight: 1.6,
      }}
    >
      <h1>LeChef — Eat From Home</h1>

      {!user ? (
        <section style={box}>
          <button onClick={() => setRegistering(false)}>
            Log in
          </button>{' '}

          <button onClick={() => setRegistering(true)}>
            Register
          </button>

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

            <button type="submit" disabled={busy}>
              {registering ? 'Register' : 'Log in'}
            </button>
          </form>

          <p>
            Demo customer: customer@lechef.com / pass12345
          </p>
          <p>
            Demo restaurant manager: restaurant@lechef.com / pass12345
          </p>
        </section>
      ) : (
        <>
          {/* Member 6: Dashboard Header */}
          <section style={box}>
            <h2>Welcome, {user.name}!</h2>

            <p>
              Role: <strong>{user.role}</strong>
            </p>

            <nav
              style={{
                display: 'flex',
                gap: 8,
                flexWrap: 'wrap',
              }}
            >
              <button
                disabled={busy}
                onClick={() => navigate('profile')}
              >
                Profile
              </button>

              <button
                disabled={busy}
                onClick={() => navigate('menu')}
              >
                Browse Menu
              </button>

              <button
                disabled={busy}
                onClick={() => navigate('orders')}
              >
                Orders
              </button>

              {(user.role === 'restaurant' ||
                user.role === 'operator') && (
                <button
                  disabled={busy}
                  onClick={() => navigate('queue')}
                >
                  Preparation Queue
                </button>
              )}

              {(user.role === 'restaurant' ||
                user.role === 'operator') && (
                <button
                  disabled={busy}
                  onClick={() => navigate('manage')}
                >
                  Manage Restaurant
                </button>
              )}

              <button disabled={busy} onClick={logout}>
                Log out
              </button>
            </nav>
          </section>

          {/* Profile View */}
          {activeView === 'profile' && (
            <section style={box}>
              <h3>My Profile</h3>

              <p>Email: {user.email}</p>
              <p>Role: {user.role}</p>

              <p>
                Name:{' '}
                <input
                  value={name}
                  onChange={e => setName(e.target.value)}
                />{' '}

                <button
                  onClick={saveName}
                  disabled={busy}
                >
                  Save
                </button>
              </p>
            </section>
          )}

          {/* Member 6: Restaurant Menu */}
          {activeView === 'menu' && (
            <section style={box}>
              <h3>Restaurant Menu</h3>

              <button
                onClick={browseMenu}
                disabled={busy}
              >
                Refresh Menu
              </button>

              {menu.length === 0 && (
                <p>No menu items loaded.</p>
              )}

              <ul>
                {menu.map(item => (
                  <li
                    key={`${item.restaurantId}-${item.id}`}
                    style={{ marginBottom: 10 }}
                  >
                    {item.restaurantName} — {item.name}
                    {' — $'}
                    {item.price.toFixed(2)}

                    {item.status === 'sold_out'
                      ? ' (Sold out)'
                      : ''}{' '}

                    {user.role === 'customer' && (
                      <button
                        disabled={
                          busy ||
                          item.status !== 'available'
                        }
                        onClick={() => placeOrder(item)}
                      >
                        Place Order
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Member 6: Order Management */}
          {activeView === 'orders' && (
            <section style={box}>
              <h3>Orders</h3>

              <button
                onClick={loadOrders}
                disabled={busy}
              >
                Refresh Orders
              </button>

              {orders.length === 0 && (
                <p>No orders to display for this account.</p>
              )}

              {orders.map(order => (
                <div
                  key={order.id}
                  style={{
                    borderTop: '1px solid #ddd',
                    marginTop: 12,
                    paddingTop: 12,
                  }}
                >
                  <strong>Order #{order.id}</strong>
                  {' — '}
                  {order.restaurantName}

                  <p>
                    {order.itemName}
                    {' | $'}
                    {order.total.toFixed(2)}
                    {' | Status: '}
                    <strong>{order.status}</strong>
                  </p>

                  {order.queuePosition !== null && (
                    <p>
                      Queue position: {order.queuePosition}
                    </p>
                  )}

                  {user.role === 'restaurant' &&
                    order.status === 'placed' && (
                    <>
                      <button
                        disabled={busy}
                        onClick={() =>
                          changeStatus(order, 'accepted')
                        }
                      >
                        Accept
                      </button>{' '}

                      <button
                        disabled={busy}
                        onClick={() =>
                          changeStatus(order, 'rejected')
                        }
                      >
                        Reject
                      </button>
                    </>
                  )}

                  {user.role === 'restaurant' &&
                    order.status === 'accepted' && (
                    <button
                      disabled={busy}
                      onClick={() =>
                        changeStatus(order, 'preparing')
                      }
                    >
                      Preparing
                    </button>
                  )}

                  {user.role === 'restaurant' &&
                    order.status === 'preparing' && (
                    <button
                      disabled={busy}
                      onClick={() =>
                        changeStatus(order, 'ready')
                      }
                    >
                      Ready
                    </button>
                  )}
                </div>
              ))}
            </section>
          )}

          {/* Member 6: Preparation Queue */}
          {activeView === 'queue' &&
            (user.role === 'restaurant' ||
              user.role === 'operator') && (
            <section style={box}>
              <h3>Preparation Queue</h3>

              <button
                onClick={loadQueue}
                disabled={busy}
              >
                Refresh Queue
              </button>

              {queues.map(queue => (
                <div key={queue.restaurantId}>
                  <h4>
                    {queue.restaurantName}
                    {' — '}
                    {queue.queueLength} waiting
                  </h4>

                  <p>
                    Waiting orders:{' '}
                    {queue.queue
                      .map(
                        entry =>
                          `#${entry.orderId} (position ${entry.position})`
                      )
                      .join(', ') || 'None'}
                  </p>

                  <p>
                    Preparing:{' '}
                    {queue.preparing
                      .map(id => `#${id}`)
                      .join(', ') || 'None'}
                  </p>

                  <p>
                    Ready:{' '}
                    {queue.ready
                      .map(id => `#${id}`)
                      .join(', ') || 'None'}
                  </p>
                </div>
              ))}
            </section>
          )}

          {/* Member 3: Restaurant management (Valeria) */}
          {activeView === 'manage' &&
            (user.role === 'restaurant' ||
              user.role === 'operator') && (
            <section style={box}>
              <h3>Restaurant management</h3>
              <button
                onClick={loadRestaurants}
                disabled={busy}
              >
                Refresh
              </button>
              {restaurants.length === 0 ? <p>Load your restaurant to manage its menu and availability.</p> : <>
                <p>
                  Restaurant:{' '}
                  {user.role === 'operator' ? <select
                      value={selectedRestaurantId}
                      onChange={event => {
                        setSelectedRestaurantId(event.target.value);
                        setSelectedItemId('');
                      }}
                    >
                      {restaurants.map(restaurant =>
                        <option key={restaurant.id} value={restaurant.id}>{restaurant.name}</option>,
                      )}
                    </select> : selectedRestaurant?.name}
                </p>
                {selectedRestaurant && <>
                  <p>
                    Restaurant status: <strong>{selectedRestaurant.status}</strong>{' '}
                    <select
                      aria-label="Change restaurant status"
                      value={selectedRestaurant.status}
                      onChange={event => changeRestaurantStatus(event.target.value as Restaurant['status'])}
                      disabled={busy}
                    >
                      <option value="open">Open</option>
                      <option value="paused">Paused</option>
                      <option value="closed">Closed</option>
                    </select>
                  </p>
                  <h4>Menu items</h4>
                  <ul>
                    {selectedRestaurant.menu.map(item => <li key={item.id}>
                      {item.name} - ${item.price} ({item.status}){' '}
                      <button disabled={busy} onClick={() => {
                        setSelectedItemId(item.id);
                        setItemName(item.name);
                        setItemPrice(String(item.price));
                      }}>Edit</button>{' '}
                      <button disabled={busy} onClick={() => toggleSoldOut(item)}>
                        Mark {item.status === 'available' ? 'sold out' : 'available'}
                      </button>
                    </li>)}
                  </ul>
                  {selectedItem && <form onSubmit={saveMenuItem}>
                    <h4>Edit {selectedItem.name}</h4>
                    <p>Name: <input value={itemName} onChange={event => setItemName(event.target.value)} required /></p>
                    <p>Price: <input type="number" min="0" step="0.01" value={itemPrice}
                      onChange={event => setItemPrice(event.target.value)} required /></p>
                    <button type="submit" disabled={busy}>Save menu item</button>{' '}
                    <button type="button" disabled={busy} onClick={() => setSelectedItemId('')}>Cancel</button>
                  </form>}
                  <form onSubmit={addMenuItem}>
                    <h4>Add menu item</h4>
                    <p>Name: <input value={newItemName} onChange={event => setNewItemName(event.target.value)} required /></p>
                    <p>Price: <input type="number" min="0" step="0.01" value={newItemPrice}
                      onChange={event => setNewItemPrice(event.target.value)} required /></p>
                    <button type="submit" disabled={busy}>Add menu item</button>
                  </form>
                </>}
              </>}
            </section>
          )}
        </>
      )}

      {/* Member 6: Notifications */}
      {notice && (
        <p role="status">{notice}</p>
      )}

      {/* Member 6: Command and Error Console */}
      <section style={{ marginTop: 20 }}>
        <h3>Command / Error Console</h3>

        <button onClick={() => setMessages([])}>
          Clear Console
        </button>

        <pre
          style={{
            background: '#111',
            color: '#fff',
            padding: 14,
            borderRadius: 8,
            minHeight: 100,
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
