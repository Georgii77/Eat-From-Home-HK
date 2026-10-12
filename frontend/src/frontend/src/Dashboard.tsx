import { useEffect, useState } from 'react';
import CommandConsole from './CommandConsole';
import { ordApi, regApi } from './api';
import type {
  LogEntry,
  MenuItem,
  Order,
  OrderStatus,
  User,
} from './types';

type Props = {
  token: string;
  user: User;
  onLogout: () => void;
};

export default function Dashboard({
  token,
  user,
  onLogout,
}: Props) {
  const [currentUser, setCurrentUser] = useState<User>(user);
  const [name, setName] = useState(user.name);
  const [menu, setMenu] = useState<MenuItem[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [loadingMenu, setLoadingMenu] = useState(false);
  const [loadingOrders, setLoadingOrders] = useState(false);

  function addLog(entry: LogEntry) {
    setLogs((old) => [...old, entry]);
  }

  async function saveProfile() {
    try {
      const updated = await regApi.updateProfile(
        token,
        name,
        addLog,
      );

      setCurrentUser(updated);
      setName(updated.name);
    } catch {}
  }

  async function browseMenu() {
    setLoadingMenu(true);

    try {
      const result = await ordApi.browseMenu(
        token,
        addLog,
      );

      setMenu(result);
    } catch {
    } finally {
      setLoadingMenu(false);
    }
  }

  async function loadOrders() {
    setLoadingOrders(true);

    try {
      const result = await ordApi.listOrders(
        token,
        addLog,
      );

      setOrders(result);
    } catch {
    } finally {
      setLoadingOrders(false);
    }
  }

  async function placeOrder(item: MenuItem) {
    try {
      const created = await ordApi.placeOrder(
        token,
        item,
        addLog,
      );

      setOrders((old) => [...old, created]);
    } catch {}
  }

  async function updateOrderStatus(
    order: Order,
    status: OrderStatus,
  ) {
    try {
      const updated = await ordApi.setOrderStatus(
        token,
        order.id,
        status,
        addLog,
      );

      setOrders((old) =>
        old.map((existing) =>
          existing.id === updated.id ? updated : existing,
        ),
      );
    } catch {}
  }

  async function logout() {
    try {
      await regApi.logout(token, addLog);
    } catch {}

    onLogout();
  }

  useEffect(() => {
    browseMenu();
  }, []);

  return (
    <main
      style={{
        maxWidth: 900,
        margin: '30px auto',
        padding: 20,
        fontFamily: 'Arial, sans-serif',
      }}
    >
      <h1>Eat From Home Dashboard</h1>

      <section
        style={{
          padding: 16,
          border: '1px solid #ddd',
          borderRadius: 8,
          marginBottom: 20,
        }}
      >
        <h2>My Profile</h2>

        <p>
          <strong>Email:</strong> {currentUser.email}
        </p>

        <p>
          <strong>Role:</strong> {currentUser.role}
        </p>

        <p>
          <strong>Name:</strong>{' '}
          <input
            value={name}
            onChange={(event) =>
              setName(event.target.value)
            }
          />{' '}

          <button onClick={saveProfile}>
            Save
          </button>
        </p>

        <button onClick={logout}>
          Log out
        </button>
      </section>

      <section
        style={{
          padding: 16,
          border: '1px solid #ddd',
          borderRadius: 8,
          marginBottom: 20,
        }}
      >
        <h2>Browse Menu</h2>

        <button
          onClick={browseMenu}
          disabled={loadingMenu}
        >
          {loadingMenu
            ? 'Loading...'
            : 'Refresh Menu'}
        </button>

        {menu.length === 0 ? (
          <p>No menu items available yet.</p>
        ) : (
          <ul>
            {menu.map((item, index) => (
              <li
                key={item.id ?? `${item.name}-${index}`}
                style={{ marginBottom: 10 }}
              >
                {item.name} - ${item.price}{' '}
                <button
                  onClick={() => placeOrder(item)}
                >
                  Place Order
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section
        style={{
          padding: 16,
          border: '1px solid #ddd',
          borderRadius: 8,
        }}
      >
        <h2>Orders</h2>

        <button
          onClick={loadOrders}
          disabled={loadingOrders}
        >
          {loadingOrders
            ? 'Loading...'
            : 'Load Orders'}
        </button>

        {orders.length === 0 ? (
          <p>
            No integrated ORD orders yet.
            Members 3 and 4 will provide the
            final order endpoints.
          </p>
        ) : (
          <div>
            {orders.map((order) => (
              <div
                key={order.id}
                style={{
                  border: '1px solid #ccc',
                  padding: 12,
                  marginTop: 12,
                  borderRadius: 6,
                }}
              >
                <p>
                  <strong>Order:</strong>{' '}
                  {order.id}
                </p>

                <p>
                  <strong>Status:</strong>{' '}
                  {order.status}
                </p>

                {order.itemName && (
                  <p>
                    <strong>Item:</strong>{' '}
                    {order.itemName}
                  </p>
                )}

                {currentUser.role === 'restaurant' ||
                currentUser.role === 'operator' ? (
                  <div
                    style={{
                      display: 'flex',
                      gap: 8,
                      flexWrap: 'wrap',
                    }}
                  >
                    <button
                      onClick={() =>
                        updateOrderStatus(
                          order,
                          'accepted',
                        )
                      }
                    >
                      Accept
                    </button>

                    <button
                      onClick={() =>
                        updateOrderStatus(
                          order,
                          'rejected',
                        )
                      }
                    >
                      Reject
                    </button>

                    <button
                      onClick={() =>
                        updateOrderStatus(
                          order,
                          'preparing',
                        )
                      }
                    >
                      Preparing
                    </button>

                    <button
                      onClick={() =>
                        updateOrderStatus(
                          order,
                          'ready',
                        )
                      }
                    >
                      Ready
                    </button>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </section>

      <CommandConsole
        logs={logs}
        onClear={() => setLogs([])}
      />
    </main>
  );
}
