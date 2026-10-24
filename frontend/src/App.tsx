import { useState, type FormEvent } from 'react';

type User = { name: string; email: string; role: string };
type BrowseMenuItem = {
  id: string;
  name: string;
  price: number;
  status: 'available' | 'sold_out';
  restaurantId: string;
  restaurantName: string;
};
type MenuItem = { id: string; name: string; price: number; status: 'available' | 'sold_out' };
type Restaurant = {
  id: string;
  name: string;
  status: 'open' | 'paused' | 'closed';
  staffEmails: string[];
  menu: MenuItem[];
};

export default function App() {
  const [registering, setRegistering] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [token, setToken] = useState('');
  const [user, setUser] = useState<User | null>(null);
  const [menu, setMenu] = useState<BrowseMenuItem[]>([]);
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [selectedRestaurantId, setSelectedRestaurantId] = useState('');
  const [selectedItemId, setSelectedItemId] = useState('');
  const [itemName, setItemName] = useState('');
  const [itemPrice, setItemPrice] = useState('');
  const [newItemName, setNewItemName] = useState('');
  const [newItemPrice, setNewItemPrice] = useState('');
  const [messages, setMessages] = useState<string[]>([]);
  const selectedRestaurant = restaurants.find(restaurant => restaurant.id === selectedRestaurantId);
  const selectedItem = selectedRestaurant?.menu.find(item => item.id === selectedItemId);
  const browsedRestaurants = [...new Map(menu.map(item => [item.restaurantId, {
    id: item.restaurantId,
    name: item.restaurantName,
  }])).values()];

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

  async function loadRestaurants() {
    try {
      const result: Restaurant[] = await request('/restaurants');
      const manageable = user?.role === 'operator'
        ? result
        : result.filter(restaurant => restaurant.staffEmails.includes(user?.email.toLowerCase() ?? '')).slice(0, 1);
      setRestaurants(manageable);
      setSelectedRestaurantId(current =>
        manageable.some(restaurant => restaurant.id === current) ? current : manageable[0]?.id ?? '',
      );
      setSelectedItemId('');
    } catch {}
  }

  async function refreshRestaurants() {
    const result: Restaurant[] = await request('/restaurants');
    const manageable = user?.role === 'operator'
      ? result
      : result.filter(restaurant => restaurant.staffEmails.includes(user?.email.toLowerCase() ?? '')).slice(0, 1);
    setRestaurants(manageable);
  }

  async function saveMenuItem(event: FormEvent) {
    event.preventDefault();
    if (!selectedRestaurant || !selectedItem) return;
    try {
      await request(`/restaurants/${selectedRestaurant.id}/menu/${selectedItem.id}`, 'PUT', {
        name: itemName,
        price: Number(itemPrice),
      });
      await refreshRestaurants();
    } catch {}
  }

  async function addMenuItem(event: FormEvent) {
    event.preventDefault();
    if (!selectedRestaurant) return;
    try {
      await request(`/restaurants/${selectedRestaurant.id}/menu`, 'POST', {
        name: newItemName,
        price: Number(newItemPrice),
      });
      setNewItemName('');
      setNewItemPrice('');
      await refreshRestaurants();
    } catch {}
  }

  async function toggleSoldOut(item: MenuItem) {
    if (!selectedRestaurant) return;
    try {
      await request(`/restaurants/${selectedRestaurant.id}/menu/${item.id}/status`, 'PUT', {
        status: item.status === 'available' ? 'sold_out' : 'available',
      });
      await refreshRestaurants();
    } catch {}
  }

  async function changeRestaurantStatus(status: Restaurant['status']) {
    if (!selectedRestaurant) return;
    try {
      await request(`/restaurants/${selectedRestaurant.id}/status`, 'PUT', { status });
      await refreshRestaurants();
    } catch {}
  }

  async function saveName() {
    try { setUser(await request('/profile', 'PUT', { name })); } catch {}
  }

  async function logout() {
    try { await request('/logout', 'POST'); } catch {}
    setToken(''); setUser(null); setMenu([]);
    setRestaurants([]); setSelectedRestaurantId(''); setSelectedItemId('');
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
      <p>Sample login: customer@lechef.com / pass12345</p>
    </section> : <section>
      <h2>My profile</h2>
      <p>Email: {user.email}</p>
      <p>Role: {user.role}</p>
      <p>Name: <input value={name} onChange={e => setName(e.target.value)} />{' '}
        <button onClick={saveName}>Save</button></p>
      <button onClick={browse}>Browse menu</button>{' '}
      {(user.role === 'restaurant' || user.role === 'operator') && <>
        <button onClick={loadRestaurants}>Manage restaurant and menu</button>{' '}
      </>}
      <button onClick={logout}>Log out</button>
      {menu.length > 0 && <section>
        <h2>Menu</h2>
        {browsedRestaurants.map(restaurant => <section key={restaurant.id}>
          <h3>{restaurant.name}</h3>
          <ul>{menu.filter(item => item.restaurantId === restaurant.id).map(item =>
            <li key={item.id}>
              {item.name} - ${item.price} ({item.status === 'sold_out' ? 'Sold out' : 'Available'})
            </li>,
          )}</ul>
        </section>)}
      </section>}
      {(user.role === 'restaurant' || user.role === 'operator') && <section>
        <h2>Restaurant management</h2>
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
              >
                <option value="open">Open</option>
                <option value="paused">Paused</option>
                <option value="closed">Closed</option>
              </select>
            </p>
            <h3>Menu items</h3>
            <ul>
              {selectedRestaurant.menu.map(item => <li key={item.id}>
                {item.name} - ${item.price} ({item.status}){' '}
                <button onClick={() => {
                  setSelectedItemId(item.id);
                  setItemName(item.name);
                  setItemPrice(String(item.price));
                }}>Edit</button>{' '}
                <button onClick={() => toggleSoldOut(item)}>
                  Mark {item.status === 'available' ? 'sold out' : 'available'}
                </button>
              </li>)}
            </ul>
            {selectedItem && <form onSubmit={saveMenuItem}>
              <h4>Edit {selectedItem.name}</h4>
              <p>Name: <input value={itemName} onChange={event => setItemName(event.target.value)} required /></p>
              <p>Price: <input type="number" min="0" step="0.01" value={itemPrice}
                onChange={event => setItemPrice(event.target.value)} required /></p>
              <button type="submit">Save menu item</button>{' '}
              <button type="button" onClick={() => setSelectedItemId('')}>Cancel</button>
            </form>}
            <form onSubmit={addMenuItem}>
              <h4>Add menu item</h4>
              <p>Name: <input value={newItemName} onChange={event => setNewItemName(event.target.value)} required /></p>
              <p>Price: <input type="number" min="0" step="0.01" value={newItemPrice}
                onChange={event => setNewItemPrice(event.target.value)} required /></p>
              <button type="submit">Add menu item</button>
            </form>
          </>}
        </>}
      </section>}
    </section>}
    <h3>Command log</h3>
    <pre style={{ background: '#eee', padding: 12, whiteSpace: 'pre-wrap' }}>
      {messages.length ? messages.join('\n') : 'No commands yet.'}
    </pre>
  </main>;
}