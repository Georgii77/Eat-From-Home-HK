import { useEffect, useRef, useState, type FormEvent } from "react";
import * as L from "leaflet";
import "leaflet/dist/leaflet.css";

// a delivery address: the text a courier reads and the spot on the map
type Address = { text: string; lat: number; lng: number };

type User = {
  name: string;
  email: string;
  role: string;
  address?: Address;
};

type MenuItem = {
  id: string;
  name: string;
  price: number;
  status: "available" | "sold_out";
  restaurantId: string;
  restaurantName: string;
};

type ManagedMenuItem = {
  id: string;
  name: string;
  price: number;
  status: "available" | "sold_out";
};

type Restaurant = {
  id: string;
  name: string;
  position: { lat: number; lng: number };
  status: "open" | "paused" | "closed";
  staffEmails: string[];
  menu: ManagedMenuItem[];
};

type OrderStatus =
  | "placed"
  | "accepted"
  | "rejected"
  | "preparing"
  | "ready"
  | "cancelled"
  | "picked_up"
  | "delivered"
  | "refunded";

type Order = {
  id: number;
  status: OrderStatus;
  restaurantName: string;
  itemName: string;
  total: number;
  queuePosition: number | null;
};

type Review = {
  orderId: number;
  restaurantId: string;
  courierId: number;
  restaurantRating: number;
  courierRating: number;
  createdAt: string;
};

type RestaurantRating = {
  restaurantId: string;
  averageRating: number | null;
  ratingCount: number;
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

type View =
  | "profile"
  | "menu"
  | "orders"
  | "queue"
  | "manage"
  | "map"
  | "delivery"
  | "pricing";

const demoLogins: Record<string, string[]> = {
  Customer: ["customer@lechef.com", "customer2@lechef.com"],
  Courier: ["courier@lechef.com", "courier2@lechef.com"],
  Restaurant: ["restaurant@lechef.com", "restaurant2@lechef.com"],
  Operator: ["operator@lechef.com"],
};

const courierExamplePositions = [
  { label: "Downtown", lat: "45.5017", lng: "-73.5673" },
  { label: "Near LeChef Downtown", lat: "45.5088", lng: "-73.5540" },
  { label: "Near Le Petit Bistro", lat: "45.5240", lng: "-73.5810" },
  { label: "Plateau", lat: "45.5200", lng: "-73.5800" },
  { label: "Concordia", lat: "45.4953", lng: "-73.5788" },
];

const box = {
  border: "1px solid #ddd",
  borderRadius: 8,
  padding: 16,
  marginBottom: 16,
};

// R-DASH-02/03: city map (Leaflet + OpenStreetMap tiles). The data comes from GET /api/dash/map,
// which already decides each restaurant's queue band, so the UI only turns bands into colours.
type Position = { lat: number; lng: number };
type QueueBand = "short" | "building" | "long";
type CourierState = "idle" | "assigned" | "carrying";

type MapView = {
  thresholds: { buildingAt: number; longAt: number };
  restaurants: Array<{
    id: string;
    name: string;
    status: "open" | "paused" | "closed";
    position: Position;
    queueLength: number;
    band: QueueBand;
    preparing: number;
    ready: number;
  }>;
  couriers: Array<{
    id: number;
    state: CourierState;
    position: Position;
    orderId: number | null;
  }>; // on duty only
  unplaced: Array<{ id: string; name: string }>; // restaurants with no valid lat/lng
  myAddress: Address | null; // customers: their own address
  addressLocked: boolean; // customers: an order is active, so the address cannot change
  delivery: { orderId: number; address: Address | null } | null; // couriers: drop-off, only after pickup
};

// DLV views used by the Delivery tab
type CourierView = {
  id: number;
  email: string;
  state: "offline" | "idle" | "assigned" | "carrying";
  position: Position;
  activeOrderId: number | null;
  activeDistance: string | null;
  offer: {
    orderId: number;
    restaurantId: string;
    offeredAt: string;
    distance: string | null;
  } | null;
};
type DispatchEntry = { orderId: number; restaurantId: string; readyAt: string };

const BAND_FILL: Record<QueueBand, string> = {
  short: "#2e7d32",
  building: "#f9a825",
  long: "#d32f2f",
};

// courier state badge colour (the state name is also in the label, so colour is not the only cue)
const COURIER_FILL: Record<CourierState, string> = {
  idle: "#1565c0",
  assigned: "#6a1b9a",
  carrying: "#ef6c00",
};

function DeliveryMap({
  view,
  role,
  showLabels,
  onSelect,
  onPick,
}: {
  view: MapView | null;
  role: string; // decides how a courier is labelled: "You", "Your courier" or "Courier N"
  showLabels: boolean;
  onSelect: (restaurantId: string) => void;
  onPick: ((lat: number, lng: number) => void) | null; // set while a customer is choosing their address on the map
}) {
  const container = useRef<HTMLDivElement>(null);
  const onSelectRef = useRef(onSelect); // a ref, so selecting a marker does not rebuild the map and reset the zoom
  onSelectRef.current = onSelect;
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;
  const empty =
    !view ||
    (view.restaurants.length === 0 &&
      view.couriers.length === 0 &&
      !view.myAddress &&
      !view.delivery?.address);

  useEffect(() => {
    if (!view || empty || !container.current) return;

    const map = L.map(container.current);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap contributors",
    }).addTo(map);

    const points: L.LatLng[] = [];

    for (const restaurant of view.restaurants) {
      const point = L.latLng(restaurant.position.lat, restaurant.position.lng);
      points.push(point);
      L.circleMarker(point, {
        radius: 12,
        color: "#222",
        weight: 2,
        fillOpacity: 1,
        fillColor: BAND_FILL[restaurant.band],
      })
        .bindTooltip(
          `${restaurant.name} · ${restaurant.queueLength} queued${restaurant.status === "open" ? "" : ` (${restaurant.status})`}`,
          { permanent: showLabels, direction: "bottom" },
        )
        .on("click", () => onSelectRef.current(restaurant.id))
        .addTo(map);
    }

    for (const courier of view.couriers) {
      const point = L.latLng(courier.position.lat, courier.position.lng);
      points.push(point);
      // a car on a disc coloured by state (the state is also in the label, so colour is not the only cue)
      const carIcon = L.divIcon({
        html: `<span style="display:inline-block;background:${COURIER_FILL[courier.state]};border:2px solid #fff;border-radius:50%;padding:1px 3px;font-size:18px;line-height:22px;box-shadow:0 1px 3px rgba(0,0,0,.5)">🚗</span>`,
        className: "",
        iconSize: [32, 32],
        iconAnchor: [16, 16],
      });
      const who =
        role === "courier"
          ? "You"
          : role === "customer"
            ? "Your courier"
            : `Courier ${courier.id}`;
      L.marker(point, { icon: carIcon })
        .bindTooltip(`${who} · ${courier.state}`, {
          permanent: showLabels,
          direction: "top",
          offset: [0, -16],
        })
        .addTo(map);
    }

    // delivery addresses: a customer's own address, or a courier's drop-off once the order is picked up
    const homeIcon = L.divIcon({
      html: '<span style="font-size:26px">🏠</span>',
      className: "",
      iconSize: [30, 30],
    });
    const addressMarkers: Array<[Address, string]> = [];
    if (view.myAddress)
      addressMarkers.push([
        view.myAddress,
        `My address: ${view.myAddress.text}`,
      ]);
    if (view.delivery?.address) {
      addressMarkers.push([
        view.delivery.address,
        `Deliver order #${view.delivery.orderId} to: ${view.delivery.address.text}`,
      ]);
    }
    for (const [address, label] of addressMarkers) {
      const point = L.latLng(address.lat, address.lng);
      points.push(point);
      L.marker(point, { icon: homeIcon })
        .bindTooltip(label, {
          permanent: showLabels,
          direction: "top",
          offset: [0, -14],
        })
        .addTo(map);
    }

    // choosing an address: the next click on the map reports its position
    map.on("click", (event: L.LeafletMouseEvent) =>
      onPickRef.current?.(event.latlng.lat, event.latlng.lng),
    );

    // dataset bounds: zoom and centre so every marker is visible; maxZoom stops a lone marker zooming in too far
    map.fitBounds(L.latLngBounds(points), { padding: [60, 60], maxZoom: 16 });

    return () => {
      map.remove();
    };
  }, [view, empty, showLabels]);

  // crosshair while choosing an address
  useEffect(() => {
    if (container.current)
      container.current.style.cursor = onPick ? "crosshair" : "";
  }, [onPick, empty]);

  // restaurants that exist but cannot be placed are named, so they are never silently missing
  const unplacedNote = view && view.unplaced.length > 0 && (
    <p style={{ fontSize: 14, color: "#b00020" }}>
      Not shown (no valid map position):{" "}
      {view.unplaced.map((entry) => entry.name).join(", ")}.
    </p>
  );

  // empty-map behaviour: nothing to plot, so say so instead of drawing a blank map
  if (!view || empty) {
    return (
      <>
        <p>No restaurants or on-duty couriers to show on the map.</p>
        {unplacedNote}
      </>
    );
  }

  const { buildingAt, longAt } = view.thresholds;
  return (
    <>
      <div
        ref={container}
        style={{ height: 420, border: "1px solid #ddd", borderRadius: 8 }}
      />
      <p style={{ fontSize: 14 }}>
        Restaurants show the number of waiting orders:{" "}
        <span style={{ color: BAND_FILL.short }}>●</span> short (under{" "}
        {buildingAt}) <span style={{ color: BAND_FILL.building }}>●</span>{" "}
        building ({buildingAt}-{longAt - 1}){" "}
        <span style={{ color: BAND_FILL.long }}>●</span> long ({longAt}+ or
        paused) 🚗 on-duty courier, coloured by state:{" "}
        <span style={{ color: COURIER_FILL.idle }}>●</span> idle{" "}
        <span style={{ color: COURIER_FILL.assigned }}>●</span> assigned{" "}
        <span style={{ color: COURIER_FILL.carrying }}>●</span> carrying.
        {(view.myAddress || view.delivery?.address) && (
          <> 🏠 = delivery address.</>
        )}
      </p>
      {unplacedNote}
    </>
  );
}

// DASH Pricing & History tab (R-DASH-01), fed by PRC:
//   GET  /api/prc/history
//   GET  /api/prc/ledger                  the entries each role may see
//   POST /api/prc/orders/:orderId/refund  operator

type LedgerEntry = {
  id: string;
  orderId: number;
  type: string;
  status: string;
  amount: number;
  createdAt: string;
};

type PriceSummary = {
  orderId: number;
  lines: Array<{ label: string; amount: number }>;
  total: number;
  status: string;
};

type PrcOrderSummary = {
  orderId: number;
  restaurantId: string;
  items: Array<{ name: string; quantity: number }>;
  status: "delivered" | "refunded";
  fare: {
    subtotal: number;
    deliveryFee: number;
    serviceFee: number;
    smallOrderSurcharge: number;
    total: number;
  };
};

type PrcQuote = {
  items: Array<{
    itemId: string;
    name: string;
    price: number;
    quantity: number;
  }>;
  fare: PrcOrderSummary["fare"];
};

type PrcLedgerEntry = {
  id: number;
  orderId: number;
  type: "charge" | "refund";
  status: "delivered" | "refunded";
  amount: number;
  recordedAt: string;
};

function toPriceSummary(summary: PrcOrderSummary): PriceSummary {
  const lines = [
    { label: "Subtotal", amount: summary.fare.subtotal },
    { label: "Delivery", amount: summary.fare.deliveryFee },
    { label: "Service", amount: summary.fare.serviceFee },
  ];
  if (summary.fare.smallOrderSurcharge > 0) {
    lines.push({
      label: "Small-order",
      amount: summary.fare.smallOrderSurcharge,
    });
  }
  return {
    orderId: summary.orderId,
    lines,
    total: summary.fare.total,
    status: summary.status,
  };
}

function PricingHistory({
  role,
  orders,
  ledger,
  summaries,
  onRefund,
  busy,
}: {
  role: string;
  orders: Order[];
  ledger?: LedgerEntry[];
  summaries?: Record<number, PriceSummary>;
  onRefund?: (orderId: number) => void;
  busy?: boolean;
}) {
  const box = {
    border: "1px solid #ddd",
    borderRadius: 8,
    padding: 16,
    marginBottom: 16,
  };
  const cell = { textAlign: "left" as const, padding: "4px 12px 4px 0" };

  return (
    <section style={box}>
      <h3>Pricing &amp; History</h3>

      <h4>{role === "operator" ? "All orders" : "My order history"}</h4>
      {orders.length === 0 ? (
        <p>No orders to show.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th style={cell}>Order</th>
              <th style={cell}>Restaurant</th>
              <th style={cell}>Item</th>
              <th style={cell}>Status</th>
              <th style={cell}>Total</th>
              <th style={cell}>Price breakdown</th>
              {role === "operator" && <th style={cell}>Refund</th>}
            </tr>
          </thead>
          <tbody>
            {orders.map((order) => {
              const summary = summaries?.[order.id];
              const charged = summary?.total ?? order.total;
              return (
                <tr key={order.id}>
                  <td style={cell}>#{order.id}</td>
                  <td style={cell}>{order.restaurantName}</td>
                  <td style={cell}>{order.itemName}</td>
                  <td style={cell}>{order.status}</td>
                  <td style={cell}>{charged.toFixed(2)}</td>
                  <td style={cell}>
                    {summary
                      ? summary.lines
                          .map(
                            (line) => `${line.label} ${line.amount.toFixed(2)}`,
                          )
                          .join(", ")
                      : "—"}
                  </td>
                  {role === "operator" && (
                    <td style={cell}>
                      {order.status === "delivered" && (
                        <button
                          disabled={busy || !onRefund}
                          onClick={() => onRefund?.(order.id)}
                        >
                          Refund
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      <h4>Ledger</h4>
      {ledger === undefined ? (
        <p>Loading ledger…</p>
      ) : ledger.length === 0 ? (
        <p>No ledger entries yet.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th style={cell}>Entry</th>
              <th style={cell}>Order</th>
              <th style={cell}>Type</th>
              <th style={cell}>Status</th>
              <th style={cell}>Amount</th>
              <th style={cell}>Recorded at</th>
            </tr>
          </thead>
          <tbody>
            {ledger.map((entry) => (
              <tr key={entry.id}>
                <td style={cell}>{entry.id}</td>
                <td style={cell}>#{entry.orderId}</td>
                <td style={cell}>{entry.type}</td>
                <td style={cell}>{entry.status}</td>
                <td style={cell}>{entry.amount.toFixed(2)}</td>
                <td style={cell}>
                  {new Date(entry.createdAt).toLocaleString()}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

export default function App() {
  const [registering, setRegistering] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [accountRole, setAccountRole] = useState("customer");
  const [token, setToken] = useState("");
  const [user, setUser] = useState<User | null>(null);

  // Member 6: Dashboard state
  const [activeView, setActiveView] = useState<View>("profile");
  const [menu, setMenu] = useState<MenuItem[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [profileRestaurant, setProfileRestaurant] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [reviewsByOrder, setReviewsByOrder] = useState<Record<number, Review>>({});
  const [restaurantRatings, setRestaurantRatings] = useState<Record<string, RestaurantRating>>({});
  const [queues, setQueues] = useState<QueueSummary[]>([]);
  const [messages, setMessages] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  const [showConsole, setShowConsole] = useState(false);
  const [showDemo, setShowDemo] = useState(false);
  const [demoRole, setDemoRole] = useState("Customer");
  const [busy, setBusy] = useState(false);
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [mapView, setMapView] = useState<MapView | null>(null);
  const [showLabels, setShowLabels] = useState(true);
  const [selectedMapId, setSelectedMapId] = useState("");
  const [pickingAddress, setPickingAddress] = useState(false);
  const [menuRestaurant, setMenuRestaurant] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [restaurantStatus, setRestaurantStatus] = useState<
    Record<string, Restaurant["status"]>
  >({});
  const [courierView, setCourierView] = useState<CourierView | null>(null);
  const [dispatchQueue, setDispatchQueue] = useState<DispatchEntry[]>([]);
  const [priceSummaries, setPriceSummaries] = useState<
    Record<number, PriceSummary>
  >({});
  const [ledger, setLedger] = useState<LedgerEntry[] | undefined>(undefined);
  const [selectedRestaurantId, setSelectedRestaurantId] = useState("");
  const [selectedItemId, setSelectedItemId] = useState("");
  const [itemName, setItemName] = useState("");
  const [quote, setQuote] = useState<PrcQuote | null>(null);
  const [restName, setRestName] = useState("");
  const [restLat, setRestLat] = useState("");
  const [restLng, setRestLng] = useState("");
  const [restStaff, setRestStaff] = useState("");
  const [courierName, setCourierName] = useState("");
  const [courierEmail, setCourierEmail] = useState("");
  const [courierPassword, setCourierPassword] = useState("");
  const [courierLat, setCourierLat] = useState("");
  const [courierLng, setCourierLng] = useState("");
  const [regLat, setRegLat] = useState("");
  const [regLng, setRegLng] = useState("");
  const [itemPrice, setItemPrice] = useState("");
  const [newItemName, setNewItemName] = useState("");
  const [newItemPrice, setNewItemPrice] = useState("");
  const selectedRestaurant = restaurants.find(
    (restaurant) => restaurant.id === selectedRestaurantId,
  );
  const selectedItem = selectedRestaurant?.menu.find(
    (item) => item.id === selectedItemId,
  );

  // Member 6: API integration and command/error logging
  async function request<T>(
    path: string,
    method = "GET",
    data?: unknown,
  ): Promise<T> {
    setMessages((old) => [...old, `${method} ${path}`]);

    try {
      const response = await fetch("/api" + path, {
        method,
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: data === undefined ? undefined : JSON.stringify(data),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || `HTTP ${response.status}`);
      }

      setMessages((old) => [
        ...old,
        `${method} ${path} - OK (${response.status})`,
      ]);

      return result as T;
    } catch (error) {
      const text = error instanceof Error ? error.message : "Unknown error";

      setMessages((old) => [...old, `${method} ${path} - ERROR: ${text}`]);

      throw error;
    }
  }

  // Member 6: Handle loading and errors
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setNotice("");

    try {
      await action();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unexpected error");
    } finally {
      setBusy(false);
    }
  }

  // REG: Registration and login
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    void run(async () => {
      if (registering) {
        await request<User>("/register", "POST", {
          name,
          email,
          password,
          role: accountRole,
          ...(accountRole === "courier"
            ? { position: { lat: Number(regLat), lng: Number(regLng) } }
            : {}),
        });

        setRegistering(false);
        setPassword("");
        setNotice("Account created. Please log in.");
      } else {
        const result = await request<{
          token: string;
          user: User;
        }>("/login", "POST", {
          email,
          password,
        });

        setToken(result.token);
        setUser(result.user);
        setName(result.user.name);
        setPassword("");
        setActiveView("map");
        setNotice("Logged in.");
      }
    });
  }

  // REG: Update profile
  function saveName() {
    void run(async () => {
      const updated = await request<User>("/profile", "PUT", { name });

      setUser(updated);
      setName(updated.name);
      setNotice("Profile updated.");
    });
  }

  // Member 6: Browse restaurant menu
  // with a restaurant id it shows only that restaurant's menu (used when a customer picks it on the map)
  function browseMenu(restaurantId = "") {
    void run(async () => {
      const list = await request<Restaurant[]>("/restaurants");
      const target = list.find((entry) => entry.id === restaurantId);

      setRestaurantStatus(
        Object.fromEntries(list.map((entry) => [entry.id, entry.status])),
      );
      setMenuRestaurant(target ? { id: target.id, name: target.name } : null);

      // the menu route only serves open restaurants, so a paused or closed one is explained here instead of being an error
      if (target && target.status !== "open") {
        setMenu([]);
        setNotice(
          `${target.name} is ${target.status} and is not taking orders right now.`,
        );
        return;
      }

      const result = await request<MenuItem[]>(
        target
          ? `/menu?restaurantId=${encodeURIComponent(target.id)}`
          : "/menu",
      );
      await Promise.all(
        [...new Set(result.map((item) => item.restaurantId))].map(
          loadRestaurantRating,
        ),
      );
      setMenu(result);
      setNotice(`Loaded ${result.length} menu items.`);
    });
  }

  function loadProfileRestaurant() {
    void run(async () => {
      const list = await request<Restaurant[]>("/restaurants");
      const own = list.find((entry) =>
        entry.staffEmails.includes(user?.email.toLowerCase() ?? ""),
      );
      setProfileRestaurant(own ? { id: own.id, name: own.name } : null);
      if (own) await loadRestaurantRating(own.id);
    });
  }

  // clicking a restaurant on the map: customers go to that restaurant's menu, other roles get its details panel
  function selectMapRestaurant(restaurantId: string) {
    if (user?.role === "customer") {
      setActiveView("menu");
      browseMenu(restaurantId);
      return;
    }
    setSelectedMapId(restaurantId);
    void run(async () => loadRestaurantRating(restaurantId));
  }

  async function loadRestaurantRating(restaurantId: string) {
    const result = await request<RestaurantRating>(
      `/rvw/restaurants/${encodeURIComponent(restaurantId)}/average-rating`,
    );
    setRestaurantRatings((old) => ({ ...old, [restaurantId]: result }));
  }

  function restaurantRatingLabel(restaurantId: string) {
    const rating = restaurantRatings[restaurantId];
    if (!rating || rating.averageRating === null) return "No ratings yet";
    return `${rating.averageRating.toFixed(2)} / 5 (${rating.ratingCount} ratings)`;
  }

  // Member 6: Load orders
  function loadOrders() {
    void run(async () => {
      const result = await request<Order[]>("/orders");

      setOrders(result);
      if (user?.role === "customer") {
        const ratings = await request<Review[]>("/rvw/ratings");
        setReviewsByOrder(
          Object.fromEntries(ratings.map((rating) => [rating.orderId, rating])),
        );
      }
      setNotice(`Loaded ${result.length} orders.`);
    });
  }

  function submitRating(event: FormEvent<HTMLFormElement>, orderId: number) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    void run(async () => {
      const rating = await request<Review>(
        `/rvw/orders/${orderId}/rating`,
        "POST",
        {
          restaurantRating: Number(values.get("restaurantRating")),
          courierRating: Number(values.get("courierRating")),
        },
      );
      setReviewsByOrder((old) => ({ ...old, [orderId]: rating }));
      await loadRestaurantRating(rating.restaurantId);
      setNotice(`Rating submitted for order #${orderId}.`);
    });
  }

  // Member 6: Preparation queue integration
  function loadQueue() {
    void run(async () => {
      const result = await request<QueueSummary[]>("/queue");

      setQueues(result);
      setNotice("Preparation queue updated.");
    });
  }

  // R-DASH-02/03: one call; the backend scopes the data to the logged-in role
  function loadMap() {
    void run(async () => {
      setMapView(await request<MapView>("/dash/map"));
    });
  }

  // refresh the map every 5 s while the Map tab is open
  useEffect(() => {
    if (!token || activeView !== "map") return;

    const timer = setInterval(async () => {
      try {
        const next = await request<MapView>("/dash/map");
        // only replace the data if something actually moved
        setMapView((old) =>
          JSON.stringify(old) === JSON.stringify(next) ? old : next,
        );
      } catch {
        /* ignore a failed tick; the next one retries */
      }
    }, 15000);

    return () => clearInterval(timer);
  }, [token, activeView]);

  // Delivery tab: a courier sees their own state and offer, an operator sees the dispatch queue
  function loadDelivery() {
    void run(async () => {
      if (user?.role === "courier") {
        setCourierView(await request<CourierView>("/dlv/courier"));
        setOrders(await request<Order[]>("/orders")); // the order's status decides which Confirm button is enabled
        setMapView(await request<MapView>("/dash/map")); // carries the delivery address once the order is picked up
      }
      if (user?.role === "operator") {
        setDispatchQueue(await request<DispatchEntry[]>("/dlv/dispatch-queue"));
        setMapView(await request<MapView>("/dash/map")); // which courier holds which order
      }
    });
  }

  function setDuty(onDuty: boolean) {
    void run(async () => {
      setCourierView(
        await request<CourierView>("/dlv/courier/duty", "PUT", { onDuty }),
      );
      setNotice(onDuty ? "You are on duty." : "You are off duty.");
    });
  }

  function answerOffer(orderId: number, accept: boolean) {
    void run(async () => {
      setCourierView(
        await request<CourierView>(
          `/dlv/offers/${orderId}/${accept ? "accept" : "decline"}`,
          "POST",
        ),
      );
      setNotice(
        accept
          ? `Offer for order #${orderId} accepted.`
          : `Offer for order #${orderId} declined.`,
      );
    });
  }

  // pause or reopen from the map's details panel; the map reloads straight away
  function setStatusFromMap(
    restaurantId: string,
    status: Restaurant["status"],
  ) {
    void run(async () => {
      await request(`/restaurants/${restaurantId}/status`, "PUT", { status });
      setMapView(await request<MapView>("/dash/map"));
      setNotice(`Restaurant status set to ${status}.`);
    });
  }

  // operator: take an order off its stalled courier and dispatch it again (R-DLV-02, Member 3's route)
  function reassignOrder(orderId: number) {
    void run(async () => {
      const result = await request<{ reason: string }>(
        `/dlv/orders/${orderId}/reassign`,
        "POST",
      );
      setDispatchQueue(await request<DispatchEntry[]>("/dlv/dispatch-queue"));
      setMapView(await request<MapView>("/dash/map"));
      setNotice(result.reason);
    });
  }

  // courier: Confirm Pickup (order ready -> picked_up) and Confirm Delivery (picked_up -> delivered), R-DASH-05
  function confirmHandoff(orderId: number, step: "pickup" | "deliver") {
    void run(async () => {
      const result = await request<{ courier: CourierView }>(
        `/dlv/orders/${orderId}/${step}`,
        "POST",
      );
      setCourierView(result.courier);
      setOrders(await request<Order[]>("/orders"));
      setMapView(await request<MapView>("/dash/map")); // the drop-off address appears after pickup
      setNotice(
        step === "pickup"
          ? `Order #${orderId} picked up.`
          : `Order #${orderId} delivered.`,
      );
    });
  }

  // customers choose where they live by clicking the map, then name the spot (no geocoding in this demo)
  function saveAddressAt(lat: number, lng: number) {
    const text = window
      .prompt("Street address for this spot:", user?.address?.text ?? "")
      ?.trim();
    setPickingAddress(false);
    if (!text) return;
    void run(async () => {
      setUser(
        await request<User>("/profile/address", "PUT", { text, lat, lng }),
      );
      setMapView(await request<MapView>("/dash/map"));
      setNotice("Delivery address saved.");
    });
  }

  function clearModuleState() {
    setOrders([]);
    setQueues([]);
    setMenu([]);
    setRestaurants([]);
    setSelectedRestaurantId("");
    setSelectedItemId("");
    setSelectedMapId("");
    setCourierView(null);
    setDispatchQueue([]);
    setPriceSummaries({});
    setLedger(undefined);
    setReviewsByOrder({});
    setRestaurantRatings({});
    setProfileRestaurant(null);
  }

  // R-DASH-06: Reset (operator). Everything shown is cleared and the visible tab is reloaded
  function resetSystem() {
    if (
      !window.confirm(
        "Restore the seeded scenario? Orders, queues, couriers, restaurants, menus, pricing and ratings will be reset.",
      )
    )
      return;
    void run(async () => {
      await request("/dash/reset", "POST");
      clearModuleState();
      setMapView(await request<MapView>("/dash/map"));
      setNotice("Restored the seeded scenario.");
      navigate(activeView === "profile" ? "map" : activeView);
    });
  }

  // Member 3: Restaurant management
  function loadRestaurants() {
    void run(async () => {
      const result = await request<Restaurant[]>("/restaurants");
      const manageable =
        user?.role === "operator"
          ? result
          : result
              .filter((restaurant) =>
                restaurant.staffEmails.includes(
                  user?.email.toLowerCase() ?? "",
                ),
              )
              .slice(0, 1);
      setRestaurants(manageable);
      setSelectedRestaurantId((current) =>
        manageable.some((restaurant) => restaurant.id === current)
          ? current
          : (manageable[0]?.id ?? ""),
      );
      setSelectedItemId("");
      setNotice(
        manageable.length
          ? `Loaded ${manageable.length} restaurant(s) to manage.`
          : "No restaurant assigned to this account.",
      );
    });
  }

  async function refreshRestaurants() {
    const result = await request<Restaurant[]>("/restaurants");
    const manageable =
      user?.role === "operator"
        ? result
        : result
            .filter((restaurant) =>
              restaurant.staffEmails.includes(user?.email.toLowerCase() ?? ""),
            )
            .slice(0, 1);
    setRestaurants(manageable);
  }

  function createRestaurant(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      const created = await request<Restaurant>("/restaurants", "POST", {
        name: restName,
        position: { lat: Number(restLat), lng: Number(restLng) },
        staffEmails: restStaff
          .split(",")
          .map((email) => email.trim())
          .filter(Boolean),
      });
      await refreshRestaurants();
      setSelectedRestaurantId(created.id);
      setSelectedItemId("");
      setRestName("");
      setRestLat("");
      setRestLng("");
      setRestStaff("");
      setNotice(`Restaurant ${created.name} created.`);
    });
  }

  function registerCourier(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      const created = await request<User>("/couriers", "POST", {
        name: courierName,
        email: courierEmail,
        password: courierPassword,
        position: { lat: Number(courierLat), lng: Number(courierLng) },
      });
      setCourierName("");
      setCourierEmail("");
      setCourierPassword("");
      setCourierLat("");
      setCourierLng("");
      setNotice(`Courier ${created.email} registered.`);
    });
  }

  function saveMenuItem(event: FormEvent) {
    event.preventDefault();
    if (!selectedRestaurant || !selectedItem) return;
    void run(async () => {
      await request(
        `/restaurants/${selectedRestaurant.id}/menu/${selectedItem.id}`,
        "PUT",
        {
          name: itemName,
          price: Number(itemPrice),
        },
      );
      await refreshRestaurants();
      setNotice("Menu item saved.");
    });
  }

  function addMenuItem(event: FormEvent) {
    event.preventDefault();
    if (!selectedRestaurant) return;
    void run(async () => {
      await request(`/restaurants/${selectedRestaurant.id}/menu`, "POST", {
        name: newItemName,
        price: Number(newItemPrice),
      });
      setNewItemName("");
      setNewItemPrice("");
      await refreshRestaurants();
      setNotice("Menu item added.");
    });
  }

  function toggleSoldOut(item: ManagedMenuItem) {
    if (!selectedRestaurant) return;
    void run(async () => {
      await request(
        `/restaurants/${selectedRestaurant.id}/menu/${item.id}/status`,
        "PUT",
        {
          status: item.status === "available" ? "sold_out" : "available",
        },
      );
      await refreshRestaurants();
      setNotice(
        `Marked ${item.name} ${item.status === "available" ? "sold out" : "available"}.`,
      );
    });
  }

  function changeRestaurantStatus(status: Restaurant["status"]) {
    if (!selectedRestaurant) return;
    void run(async () => {
      await request(`/restaurants/${selectedRestaurant.id}/status`, "PUT", {
        status,
      });
      await refreshRestaurants();
      setNotice(`Restaurant status set to ${status}.`);
    });
  }

  function showPrice(item: MenuItem) {
    void run(async () => {
      setQuote(
        await request<PrcQuote>("/prc/quote", "POST", {
          restaurantId: item.restaurantId,
          items: [{ itemId: item.id, quantity: 1 }],
        }),
      );
    });
  }

  // Member 6: Customer places an order
  function placeOrder(item: MenuItem) {
    void run(async () => {
      const created = await request<Order>("/orders", "POST", {
        restaurantId: item.restaurantId,
        items: [
          {
            itemId: item.id,
            quantity: 1,
          },
        ],
      });

      setOrders((old) => [
        created,
        ...old.filter((order) => order.id !== created.id),
      ]);

      setNotice(
        `Order #${created.id} placed. Restaurant staff can now accept or reject it.`,
      );
    });
  }

  // Member 6: Order status integration
  function changeStatus(order: Order, status: OrderStatus) {
    void run(async () => {
      const updated = await request<Order>(
        `/orders/${order.id}/status`,
        "PUT",
        { status },
      );

      setOrders((old) =>
        old.map((value) => (value.id === order.id ? updated : value)),
      );

      setNotice(`Order #${order.id} changed to ${status}.`);
    });
  }

  function loadPricing() {
    void run(async () => {
      const result = await request<Order[]>("/orders");
      const history = await request<PrcOrderSummary[]>("/prc/history");
      const listed = new Set(result.map((order) => order.id));
      setOrders([
        ...result,
        ...history
          .filter((summary) => !listed.has(summary.orderId))
          .map((summary) => ({
            id: summary.orderId,
            status: summary.status,
            restaurantName: summary.restaurantId,
            itemName: summary.items
              .map((item) => `${item.name} x${item.quantity}`)
              .join(", "),
            total: summary.fare.total,
            queuePosition: null,
          })),
      ]);

      const mapped: Record<number, PriceSummary> = {};
      for (const summary of history) {
        mapped[summary.orderId] = toPriceSummary(summary);
      }
      setPriceSummaries(mapped);

      const entries = await request<PrcLedgerEntry[]>("/prc/ledger");
      setLedger(
        entries.map((entry) => ({
          id: String(entry.id),
          orderId: entry.orderId,
          type: entry.type,
          status: entry.status,
          amount: entry.amount,
          createdAt: entry.recordedAt,
        })),
      );

      setNotice(`Loaded ${history.length} priced order(s).`);
    });
  }

  function refundOrder(orderId: number) {
    void run(async () => {
      const result = await request<{ summary: PrcOrderSummary; order: Order }>(
        `/prc/orders/${orderId}/refund`,
        "POST",
      );
      setOrders((old) =>
        old.map((order) => (order.id === orderId ? result.order : order)),
      );
      setPriceSummaries((old) => ({
        ...old,
        [orderId]: toPriceSummary(result.summary),
      }));
      if (user?.role === "operator") {
        const entries = await request<PrcLedgerEntry[]>("/prc/ledger");
        setLedger(
          entries.map((entry) => ({
            id: String(entry.id),
            orderId: entry.orderId,
            type: entry.type,
            status: entry.status,
            amount: entry.amount,
            createdAt: entry.recordedAt,
          })),
        );
      }
      setNotice(`Order #${orderId} refunded.`);
    });
  }

  // REG: Logout
  function logout() {
    void run(async () => {
      try {
        await request("/logout", "POST");
      } finally {
        setToken("");
        setUser(null);
        setName("");
        setPassword("");
        clearModuleState();
        setMapView(null);
        setPickingAddress(false);
        setMenuRestaurant(null);
        setRestaurantStatus({});
        setActiveView("profile");
      }
    });
  }

  // R-DASH-01: each role only gets the tabs for the actions it may use
  const role = user?.role;
  const tabs: Array<{ view: View; label: string }> = [
    { view: "map", label: "Map" },
    ...(role !== "courier"
      ? [{ view: "orders" as View, label: "Orders" }]
      : []),
    ...(role === "courier" || role === "operator"
      ? [{ view: "delivery" as View, label: "Delivery" }]
      : []),
    { view: "pricing", label: "Pricing & History" },
    ...(role === "customer"
      ? [{ view: "menu" as View, label: "Browse Menu" }]
      : []),
    ...(role === "restaurant" || role === "operator"
      ? [
          { view: "queue" as View, label: "Preparation Queue" },
          { view: "manage" as View, label: "Manage Restaurant" },
        ]
      : []),
    { view: "profile", label: "Profile" },
  ];
  const mapSelected = mapView?.restaurants.find(
    (entry) => entry.id === selectedMapId,
  );
  // orders a courier has accepted or picked up: what an operator may reassign (not after pickup)
  const heldOrders = (mapView?.couriers ?? []).flatMap((courier) =>
    courier.orderId !== null
      ? [
          {
            orderId: courier.orderId,
            courierId: courier.id,
            label: courier.state === "carrying" ? "picked up" : "accepted",
            locked: courier.state === "carrying",
          },
        ]
      : [],
  );
  // a restaurant account only ever has its own restaurant on the map, so it is selected by default
  const infoRestaurant =
    role === "restaurant"
      ? mapView?.restaurants[0]
      : role === "operator"
        ? mapSelected
        : undefined;

  // Member 6: Dashboard navigation
  function navigate(view: View) {
    setActiveView(view);

    if (view === "menu") {
      browseMenu();
    }

    if (view === "orders") {
      loadOrders();
    }

    if (view === "queue") {
      loadQueue();
    }

    if (view === "manage") {
      loadRestaurants();
    }

    if (view === "map") {
      loadMap();
    }

    if (view === "delivery") {
      loadDelivery();
    }

    if (view === "profile" && role === "restaurant") {
      loadProfileRestaurant();
    }

    if (view === "profile" && role === "courier") {
      void run(async () => {
        setCourierView(await request<CourierView>("/dlv/courier"));
      });
    }

    if (view === "pricing") {
      loadPricing();
    }
  }

  // the map is the landing view, so load it as soon as someone is logged in
  useEffect(() => {
    if (token) loadMap();
  }, [token]);

  return (
    <main
      style={{
        maxWidth: 850,
        margin: "30px auto",
        padding: 20,
        fontFamily: "Arial, sans-serif",
        lineHeight: 1.6,
      }}
    >
      <h1>LeChef</h1>

      {!user && (
        <div style={{ marginBottom: 16 }}>
          <strong>Food Delivery Application for Fine Dining</strong>
          <p style={{ fontSize: 14, color: "#555", margin: "4px 0 0" }}>
            Welcome to LeChef. We bring fine dining restaurants straight to your door.
          </p>
          <p style={{ fontSize: 14, color: "#555", margin: "8px 0 0" }}>
            Start by browsing. Every restaurant's menu is in one place, and each one shows its average rating, so you know what other diners think before you order.
          </p>
          <p style={{ fontSize: 14, color: "#555", margin: "8px 0 0" }}>
            When you're ready, add dishes to your order. Before you confirm, you can open the price breakdown to see exactly what you're paying for, with no surprises at checkout.
          </p>
          <p style={{ fontSize: 14, color: "#555", margin: "8px 0 0" }}>
            After you place your order, you can follow it from the kitchen to your door. The map shows where your courier is, and the orders page shows every step along the way.
          </p>
          <p style={{ fontSize: 14, color: "#555", margin: "8px 0 0" }}>
            Once your meal arrives, tell us how it went. You can rate the restaurant and your courier, one rating per delivered order, and your feedback helps the next guest choose well.
          </p>
          <p style={{ fontSize: 14, color: "#555", margin: "8px 0 0" }}>
            Whether you're a customer, a restaurant, a courier or an operator, LeChef gives you the view you need. Thank you for dining with us.
          </p>
        </div>
      )}

      {!user ? (
        <div style={{ display: "flex", gap: 16, alignItems: "flex-start" }}>
          <section style={{ ...box, minWidth: 220 }}>
            <button onClick={() => setShowDemo(!showDemo)}>
              {showDemo ? "Hide demo logins" : "Show demo logins"}
            </button>
            {showDemo && (
              <>
                <nav
                  style={{
                    display: "flex",
                    gap: 8,
                    flexWrap: "wrap",
                    marginTop: 8,
                  }}
                >
                  {Object.keys(demoLogins).map((role) => (
                    <button
                      key={role}
                      onClick={() => setDemoRole(role)}
                      style={
                        demoRole === role
                          ? { fontWeight: "bold", textDecoration: "underline" }
                          : undefined
                      }
                    >
                      {role}
                    </button>
                  ))}
                </nav>
                {demoLogins[demoRole].map((email) => (
                  <p key={email}>{email} / pass12345</p>
                ))}
              </>
            )}
          </section>
          <section style={{ ...box, flex: 1 }}>
            {registering && (
              <button onClick={() => setRegistering(false)}>Log in</button>
            )}{" "}
            <button onClick={() => setRegistering(true)}>Register</button>
            <h2>{registering ? "Create account" : "Log in"}</h2>
            <form onSubmit={submit}>
              {registering && (
                <p>
                  Name:{" "}
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                  />
                </p>
              )}
              {registering && (
                <p>
                  Role:{" "}
                  <select
                    value={accountRole}
                    onChange={(e) => setAccountRole(e.target.value)}
                  >
                    <option value="customer">Customer</option>
                    <option value="courier">Courier</option>
                    <option value="restaurant">Restaurant</option>
                    <option value="operator">Operator</option>
                  </select>
                </p>
              )}
              {registering && accountRole === "courier" && (
                <p>
                  Example:{" "}
                  <select
                    value={
                      courierExamplePositions.find(
                        (point) => point.lat === regLat && point.lng === regLng,
                      )
                        ? `${regLat},${regLng}`
                        : ""
                    }
                    onChange={(e) => {
                      const [lat, lng] = e.target.value.split(",");
                      if (!lat || !lng) return;
                      setRegLat(lat);
                      setRegLng(lng);
                    }}
                  >
                    <option value="">Choose a location</option>
                    {courierExamplePositions.map((point) => (
                      <option
                        key={point.label}
                        value={`${point.lat},${point.lng}`}
                      >
                        {point.label}
                      </option>
                    ))}
                  </select>{" "}
                  Latitude:{" "}
                  <input
                    type="number"
                    step="any"
                    value={regLat}
                    onChange={(e) => setRegLat(e.target.value)}
                    required
                  />{" "}
                  Longitude:{" "}
                  <input
                    type="number"
                    step="any"
                    value={regLng}
                    onChange={(e) => setRegLng(e.target.value)}
                    required
                  />
                </p>
              )}

              <p>
                Email:{" "}
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </p>

              <p>
                Password:{" "}
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </p>

              <button type="submit" disabled={busy}>
                {registering ? "Register" : "Log in"}
              </button>
            </form>
            <h3>Restaurants and operators</h3>
            <p>
              Email contact@lechef.com to apply. Include your business name,
              address and phone number. For a restaurant, include the menu. For
              an operator, include your name and the role requested.
            </p>
            <h3>Couriers</h3>
            <p>
              Register with the Courier role in the form above, then go on duty
              from the Delivery tab.
            </p>
          </section>
        </div>
      ) : (
        <>
          {/* DASH: information area and role-scoped tab bar */}
          <section style={box}>
            <h2>Welcome, {user.name}!</h2>

            <p>
              Logged in as <strong>{user.email}</strong> · Role:{" "}
              <strong>{user.role}</strong>
            </p>

            {infoRestaurant && (
              <p>
                Restaurant: <strong>{infoRestaurant.name}</strong> (
                {infoRestaurant.status}) · queued{" "}
                <strong>{infoRestaurant.queueLength}</strong> · in preparation{" "}
                <strong>{infoRestaurant.preparing}</strong> · ready{" "}
                <strong>{infoRestaurant.ready}</strong>
              </p>
            )}

            {user.role === "operator" && (
              <p>
                <button disabled={busy} onClick={resetSystem}>
                  Reset to seeded state
                </button>
              </p>
            )}

            <nav
              style={{
                display: "flex",
                gap: 8,
                flexWrap: "wrap",
              }}
            >
              {tabs.map((tab) => (
                <button
                  key={tab.view}
                  disabled={busy}
                  onClick={() => navigate(tab.view)}
                  style={
                    activeView === tab.view
                      ? { fontWeight: "bold", textDecoration: "underline" }
                      : undefined
                  }
                >
                  {tab.label}
                </button>
              ))}

              <button disabled={busy} onClick={logout}>
                Log out
              </button>
            </nav>
          </section>

          {/* Profile View */}
          {activeView === "profile" && (
            <section style={box}>
              <h3>My Profile</h3>

              <p>Email: {user.email}</p>
              <p>Role: {user.role}</p>
              {user.role === "courier" && courierView && (
                <p>
                  Position: {courierView.position.lat},{" "}
                  {courierView.position.lng}
                </p>
              )}
              {user.role === "restaurant" && profileRestaurant && (
                <>
                  <p>Restaurant: {profileRestaurant.name}</p>
                  <p>
                    Average rating:{" "}
                    {restaurantRatingLabel(profileRestaurant.id)}
                  </p>
                </>
              )}
              {user.role === "customer" && (
                <p>
                  Delivery address:{" "}
                  {user.address
                    ? user.address.text
                    : "not set (choose it on the Map tab)"}
                </p>
              )}

              <p>
                Name:{" "}
                <input value={name} onChange={(e) => setName(e.target.value)} />{" "}
                <button onClick={saveName} disabled={busy}>
                  Save
                </button>
              </p>
            </section>
          )}

          {/* Member 6: Restaurant Menu */}
          {activeView === "menu" && (
            <section style={box}>
              <h3>Restaurant Menu</h3>
              <button
                onClick={() => browseMenu(menuRestaurant?.id)}
                disabled={busy}
              >
                Refresh Menu
              </button>{" "}
              {menuRestaurant && (
                <button onClick={() => browseMenu()} disabled={busy}>
                  Show all restaurants
                </button>
              )}
              {user.role === "customer" && !user.address && (
                <p style={{ color: "#b00020" }}>
                  Set your delivery address on the Map tab before placing an
                  order.
                </p>
              )}
              {menu.length === 0 && <p>No menu items loaded.</p>}
              {[...new Set(menu.map((item) => item.restaurantId))].map(
                (restaurantId) => {
                  const items = menu.filter(
                    (item) => item.restaurantId === restaurantId,
                  );
                  return (
                    <div key={restaurantId} style={{ marginTop: 16 }}>
                      <h4 style={{ margin: 0 }}>{items[0].restaurantName}</h4>
                      <p style={{ margin: "4px 0" }}>
                        {restaurantRatingLabel(restaurantId)}
                      </p>
                      <ul>
                        {items.map((item) => (
                          <li key={item.id} style={{ marginBottom: 10 }}>
                            {item.name}
                            {" — $"}
                            {item.price.toFixed(2)}
                            {item.status === "sold_out" ? " (Sold out)" : ""}
                            {restaurantStatus[item.restaurantId] &&
                            restaurantStatus[item.restaurantId] !== "open"
                              ? ` (Restaurant ${restaurantStatus[item.restaurantId]})`
                              : ""}{" "}
                            {user.role === "customer" && (
                              <>
                                <button
                                  disabled={
                                    busy ||
                                    item.status !== "available" ||
                                    restaurantStatus[item.restaurantId] !==
                                      "open" ||
                                    !user.address
                                  }
                                  onClick={() => placeOrder(item)}
                                >
                                  Place Order
                                </button>{" "}
                                <button
                                  disabled={busy}
                                  onClick={() => showPrice(item)}
                                >
                                  Show price
                                </button>
                              </>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                },
              )}
            </section>
          )}

          {/* Member 6: Order Management */}
          {activeView === "orders" && (
            <section style={box}>
              <h3>Orders</h3>

              <button onClick={loadOrders} disabled={busy}>
                Refresh Orders
              </button>

              {orders.length === 0 && (
                <p>No orders to display for this account.</p>
              )}

              {orders.map((order) => (
                <div
                  key={order.id}
                  style={{
                    borderTop: "1px solid #ddd",
                    marginTop: 12,
                    paddingTop: 12,
                  }}
                >
                  <strong>Order #{order.id}</strong>
                  {" — "}
                  {order.restaurantName}

                  <p>
                    {order.itemName}
                    {" | $"}
                    {order.total.toFixed(2)}
                    {" | Status: "}
                    <strong>{order.status}</strong>
                  </p>

                  {user.role === "customer" && order.status === "delivered" && (
                    <>
                      {reviewsByOrder[order.id] && (
                        <p>
                          Your ratings — restaurant:{" "}
                          {reviewsByOrder[order.id].restaurantRating}/5, courier:{" "}
                          {reviewsByOrder[order.id].courierRating}/5.
                        </p>
                      )}
                      {!reviewsByOrder[order.id] && (
                        <form onSubmit={(event) => submitRating(event, order.id)}>
                          <label>
                            Restaurant rating{" "}
                            <select name="restaurantRating" defaultValue="" required>
                              <option value="" disabled>Select 1–5</option>
                              {[1, 2, 3, 4, 5].map((score) => (
                                <option key={score} value={score}>{score}</option>
                              ))}
                            </select>
                          </label>{" "}
                          <label>
                            Courier rating{" "}
                            <select name="courierRating" defaultValue="" required>
                              <option value="" disabled>Select 1–5</option>
                              {[1, 2, 3, 4, 5].map((score) => (
                                <option key={score} value={score}>{score}</option>
                              ))}
                            </select>
                          </label>{" "}
                          <button type="submit" disabled={busy}>
                            Submit rating
                          </button>
                        </form>
                      )}
                    </>
                  )}

                  {order.queuePosition !== null && (
                    <p>Queue position: {order.queuePosition}</p>
                  )}

                  {user.role === "customer" && order.status === "placed" && (
                    <button
                      disabled={busy}
                      onClick={() => changeStatus(order, "cancelled")}
                    >
                      Cancel order
                    </button>
                  )}

                  {user.role === "restaurant" && order.status === "placed" && (
                    <>
                      <button
                        disabled={busy}
                        onClick={() => changeStatus(order, "accepted")}
                      >
                        Accept
                      </button>{" "}
                      <button
                        disabled={busy}
                        onClick={() => changeStatus(order, "rejected")}
                      >
                        Reject
                      </button>
                    </>
                  )}

                  {user.role === "restaurant" &&
                    order.status === "accepted" && (
                      <button
                        disabled={busy}
                        onClick={() => changeStatus(order, "preparing")}
                      >
                        Preparing
                      </button>
                    )}

                  {user.role === "restaurant" &&
                    order.status === "preparing" && (
                      <button
                        disabled={busy}
                        onClick={() => changeStatus(order, "ready")}
                      >
                        Ready
                      </button>
                    )}
                </div>
              ))}
            </section>
          )}

          {/* R-DASH-02/03: Map */}
          {activeView === "map" && (
            <section style={box}>
              <h3>Map</h3>
              <button onClick={loadMap} disabled={busy}>
                Refresh Map
              </button>{" "}
              <label>
                <input
                  type="checkbox"
                  checked={showLabels}
                  onChange={(event) => setShowLabels(event.target.checked)}
                />{" "}
                Show labels
              </label>
              {user.role === "customer" && (
                <p>
                  Delivery address:{" "}
                  <strong>
                    {user.address ? user.address.text : "not set"}
                  </strong>{" "}
                  <button
                    disabled={busy || !!mapView?.addressLocked}
                    onClick={() => setPickingAddress((picking) => !picking)}
                  >
                    {pickingAddress
                      ? "Cancel"
                      : user.address
                        ? "Change address on map"
                        : "Set address on map"}
                  </button>
                  {mapView?.addressLocked && (
                    <>
                      {" "}
                      You cannot change your address while an order is active.
                    </>
                  )}
                  {pickingAddress && (
                    <> Click the map where you want your order delivered.</>
                  )}
                </p>
              )}
              <DeliveryMap
                view={mapView}
                role={user.role}
                showLabels={showLabels}
                onSelect={selectMapRestaurant}
                onPick={pickingAddress ? saveAddressAt : null}
              />
              {mapSelected && (
                <div
                  style={{
                    borderTop: "1px solid #ddd",
                    marginTop: 8,
                    paddingTop: 8,
                  }}
                >
                  <h4 style={{ margin: 0 }}>{mapSelected.name}</h4>
                  <p>
                    Status: <strong>{mapSelected.status}</strong> · queued{" "}
                    {mapSelected.queueLength} · in preparation{" "}
                    {mapSelected.preparing} · ready {mapSelected.ready}
                  </p>
                  <p>
                    Average restaurant rating:{" "}
                    {restaurantRatingLabel(mapSelected.id)}
                  </p>
                  {(user.role === "restaurant" || user.role === "operator") && (
                    <>
                      <button
                        disabled={busy || mapSelected.status === "paused"}
                        onClick={() =>
                          setStatusFromMap(mapSelected.id, "paused")
                        }
                      >
                        Pause restaurant
                      </button>{" "}
                      <button
                        disabled={busy || mapSelected.status === "open"}
                        onClick={() => setStatusFromMap(mapSelected.id, "open")}
                      >
                        Reopen restaurant
                      </button>
                    </>
                  )}
                </div>
              )}
            </section>
          )}

          {/* DASH: Pricing & History (PRC) */}
          {activeView === "pricing" && (
            <PricingHistory
              role={user.role}
              orders={orders}
              summaries={priceSummaries}
              ledger={ledger}
              onRefund={user.role === "operator" ? refundOrder : undefined}
              busy={busy}
            />
          )}

          {/* DASH: Delivery (courier duty and offers, operator dispatch queue) */}
          {activeView === "delivery" &&
            (user.role === "courier" || user.role === "operator") && (
              <section style={box}>
                <h3>Delivery</h3>

                <button onClick={loadDelivery} disabled={busy}>
                  Refresh Delivery
                </button>

                {user.role === "courier" && courierView && (
                  <>
                    <p>
                      Status: <strong>{courierView.state}</strong>
                      {courierView.activeOrderId !== null && (
                        <> · order #{courierView.activeOrderId}</>
                      )}
                    </p>
                    <button
                      disabled={busy || courierView.state !== "offline"}
                      onClick={() => setDuty(true)}
                    >
                      Go on duty
                    </button>{" "}
                    <button
                      disabled={
                        busy ||
                        courierView.state === "offline" ||
                        courierView.state === "carrying"
                      }
                      onClick={() => setDuty(false)}
                    >
                      Go off duty
                    </button>
                    {courierView.state === "carrying" && (
                      <p>
                        <strong>Deliver to:</strong>{" "}
                        {mapView?.delivery?.address
                          ? mapView.delivery.address.text
                          : "no address on file for this customer"}
                      </p>
                    )}
                    {courierView.activeOrderId !== null && (
                      <p>
                        Order #{courierView.activeOrderId}
                        {courierView.activeDistance &&
                          ` (${courierView.activeDistance} away)`}{" "}
                        is <strong>
                          {orders.find(
                            (order) => order.id === courierView.activeOrderId,
                          )?.status ?? "unknown"}
                        </strong>
                        .{" "}
                        <button
                          disabled={
                            busy ||
                            orders.find(
                              (order) => order.id === courierView.activeOrderId,
                            )?.status !== "ready"
                          }
                          onClick={() =>
                            confirmHandoff(courierView.activeOrderId!, "pickup")
                          }
                        >
                          Confirm Pickup
                        </button>{" "}
                        <button
                          disabled={
                            busy ||
                            orders.find(
                              (order) => order.id === courierView.activeOrderId,
                            )?.status !== "picked_up"
                          }
                          onClick={() =>
                            confirmHandoff(
                              courierView.activeOrderId!,
                              "deliver",
                            )
                          }
                        >
                          Confirm Delivery
                        </button>
                      </p>
                    )}
                    {courierView.offer ? (
                      <p>
                        Offer: order #{courierView.offer.orderId} from{" "}
                        {courierView.offer.restaurantId}
                        {courierView.offer.distance &&
                          ` (${courierView.offer.distance} away)`}{" "}
                        <button
                          disabled={busy}
                          onClick={() =>
                            answerOffer(courierView.offer!.orderId, true)
                          }
                        >
                          Accept
                        </button>{" "}
                        <button
                          disabled={busy}
                          onClick={() =>
                            answerOffer(courierView.offer!.orderId, false)
                          }
                        >
                          Decline
                        </button>
                      </p>
                    ) : (
                      <p>No offer right now.</p>
                    )}
                  </>
                )}

                {user.role === "operator" && (
                  <>
                    <h4>Orders held by couriers</h4>
                    {heldOrders.length === 0 ? (
                      <p>No courier is holding an order.</p>
                    ) : (
                      <ul>
                        {heldOrders.map((held) => (
                          <li key={held.orderId}>
                            Order #{held.orderId} — Courier {held.courierId} (
                            {held.label}){" "}
                            <button
                              disabled={busy || held.locked}
                              onClick={() => reassignOrder(held.orderId)}
                            >
                              Reassign
                            </button>
                            {held.locked && <> (already picked up)</>}
                          </li>
                        ))}
                      </ul>
                    )}

                    <p>
                      Orders ready but waiting for a courier:{" "}
                      {dispatchQueue.length}
                    </p>
                    <ul>
                      {dispatchQueue.map((entry) => (
                        <li key={entry.orderId}>
                          Order #{entry.orderId} from {entry.restaurantId}{" "}
                          (ready {new Date(entry.readyAt).toLocaleTimeString()})
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </section>
            )}

          {/* Member 6: Preparation Queue */}
          {activeView === "queue" &&
            (user.role === "restaurant" || user.role === "operator") && (
              <section style={box}>
                <h3>Preparation Queue</h3>

                <button onClick={loadQueue} disabled={busy}>
                  Refresh Queue
                </button>

                {queues.map((queue) => (
                  <div key={queue.restaurantId}>
                    <h4>
                      {queue.restaurantName}
                      {" — "}
                      {queue.queueLength} waiting
                    </h4>

                    <p>
                      Waiting orders:{" "}
                      {queue.queue
                        .map(
                          (entry) =>
                            `#${entry.orderId} (position ${entry.position})`,
                        )
                        .join(", ") || "None"}
                    </p>

                    <p>
                      Preparing:{" "}
                      {queue.preparing.map((id) => `#${id}`).join(", ") ||
                        "None"}
                    </p>

                    <p>
                      Ready:{" "}
                      {queue.ready.map((id) => `#${id}`).join(", ") || "None"}
                    </p>
                  </div>
                ))}
              </section>
            )}

          {/* Member 3: Restaurant management (Valeria) */}
          {activeView === "manage" &&
            (user.role === "restaurant" || user.role === "operator") && (
              <section style={box}>
                <h3>Restaurant management</h3>
                <button onClick={loadRestaurants} disabled={busy}>
                  Refresh
                </button>
                {user.role === "operator" && (
                  <form onSubmit={createRestaurant}>
                    <h4>Create restaurant</h4>
                    <p>
                      Name:{" "}
                      <input
                        value={restName}
                        onChange={(event) => setRestName(event.target.value)}
                        required
                      />
                    </p>
                    <p>
                      Latitude:{" "}
                      <input
                        type="number"
                        step="any"
                        value={restLat}
                        onChange={(event) => setRestLat(event.target.value)}
                        required
                      />{" "}
                      Longitude:{" "}
                      <input
                        type="number"
                        step="any"
                        value={restLng}
                        onChange={(event) => setRestLng(event.target.value)}
                        required
                      />
                    </p>
                    <p>
                      Staff emails (comma separated):{" "}
                      <input
                        value={restStaff}
                        onChange={(event) => setRestStaff(event.target.value)}
                      />
                    </p>
                    <button type="submit" disabled={busy}>
                      Create restaurant
                    </button>
                  </form>
                )}
                {user.role === "operator" && (
                  <form onSubmit={registerCourier}>
                    <h4>Register courier</h4>
                    <p>
                      Name:{" "}
                      <input
                        value={courierName}
                        onChange={(event) => setCourierName(event.target.value)}
                        required
                      />
                    </p>
                    <p>
                      Email:{" "}
                      <input
                        type="email"
                        value={courierEmail}
                        onChange={(event) =>
                          setCourierEmail(event.target.value)
                        }
                        required
                      />
                    </p>
                    <p>
                      Password:{" "}
                      <input
                        type="password"
                        value={courierPassword}
                        onChange={(event) =>
                          setCourierPassword(event.target.value)
                        }
                        required
                      />
                    </p>
                    <p>
                      Latitude:{" "}
                      <input
                        type="number"
                        step="any"
                        value={courierLat}
                        onChange={(event) => setCourierLat(event.target.value)}
                        required
                      />{" "}
                      Longitude:{" "}
                      <input
                        type="number"
                        step="any"
                        value={courierLng}
                        onChange={(event) => setCourierLng(event.target.value)}
                        required
                      />
                    </p>
                    <button type="submit" disabled={busy}>
                      Register courier
                    </button>
                  </form>
                )}
                {restaurants.length === 0 ? (
                  <p>
                    Load your restaurant to manage its menu and availability.
                  </p>
                ) : (
                  <>
                    <p>
                      Restaurant:{" "}
                      {user.role === "operator" ? (
                        <select
                          value={selectedRestaurantId}
                          onChange={(event) => {
                            setSelectedRestaurantId(event.target.value);
                            setSelectedItemId("");
                          }}
                        >
                          {restaurants.map((restaurant) => (
                            <option key={restaurant.id} value={restaurant.id}>
                              {restaurant.name}
                            </option>
                          ))}
                        </select>
                      ) : (
                        selectedRestaurant?.name
                      )}
                    </p>
                    {selectedRestaurant && (
                      <>
                        <p>
                          Restaurant status:{" "}
                          <strong>{selectedRestaurant.status}</strong>{" "}
                          <select
                            aria-label="Change restaurant status"
                            value={selectedRestaurant.status}
                            onChange={(event) =>
                              changeRestaurantStatus(
                                event.target.value as Restaurant["status"],
                              )
                            }
                            disabled={busy}
                          >
                            <option value="open">Open</option>
                            <option value="paused">Paused</option>
                            <option value="closed">Closed</option>
                          </select>
                        </p>
                        <h4>Menu items</h4>
                        <ul>
                          {selectedRestaurant.menu.map((item) => (
                            <li key={item.id}>
                              {item.name} - ${item.price} ({item.status}){" "}
                              <button
                                disabled={busy}
                                onClick={() => {
                                  setSelectedItemId(item.id);
                                  setItemName(item.name);
                                  setItemPrice(String(item.price));
                                }}
                              >
                                Edit
                              </button>{" "}
                              <button
                                disabled={busy}
                                onClick={() => toggleSoldOut(item)}
                              >
                                Mark{" "}
                                {item.status === "available"
                                  ? "sold out"
                                  : "available"}
                              </button>
                            </li>
                          ))}
                        </ul>
                        {selectedItem && (
                          <form onSubmit={saveMenuItem}>
                            <h4>Edit {selectedItem.name}</h4>
                            <p>
                              Name:{" "}
                              <input
                                value={itemName}
                                onChange={(event) =>
                                  setItemName(event.target.value)
                                }
                                required
                              />
                            </p>
                            <p>
                              Price:{" "}
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={itemPrice}
                                onChange={(event) =>
                                  setItemPrice(event.target.value)
                                }
                                required
                              />
                            </p>
                            <button type="submit" disabled={busy}>
                              Save menu item
                            </button>{" "}
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setSelectedItemId("")}
                            >
                              Cancel
                            </button>
                          </form>
                        )}
                        <form onSubmit={addMenuItem}>
                          <h4>Add menu item</h4>
                          <p>
                            Name:{" "}
                            <input
                              value={newItemName}
                              onChange={(event) =>
                                setNewItemName(event.target.value)
                              }
                              required
                            />
                          </p>
                          <p>
                            Price:{" "}
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={newItemPrice}
                              onChange={(event) =>
                                setNewItemPrice(event.target.value)
                              }
                              required
                            />
                          </p>
                          <button type="submit" disabled={busy}>
                            Add menu item
                          </button>
                        </form>
                      </>
                    )}
                  </>
                )}
              </section>
            )}
        </>
      )}

      {quote && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,.4)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <div
            style={{
              background: "#fff",
              borderRadius: 8,
              padding: 20,
              minWidth: 280,
            }}
          >
            <h3>Price breakdown</h3>
            <ul>
              {quote.items.map((line) => (
                <li key={line.itemId}>
                  {line.quantity} x {line.name} — $
                  {(line.price * line.quantity).toFixed(2)}
                </li>
              ))}
            </ul>
            <p>Subtotal: ${quote.fare.subtotal.toFixed(2)}</p>
            <p>Delivery fee: ${quote.fare.deliveryFee.toFixed(2)}</p>
            <p>Service fee: ${quote.fare.serviceFee.toFixed(2)}</p>
            {quote.fare.smallOrderSurcharge > 0 && (
              <p>
                Small-order surcharge: $
                {quote.fare.smallOrderSurcharge.toFixed(2)}
              </p>
            )}
            <p>
              <strong>Total: ${quote.fare.total.toFixed(2)}</strong>
            </p>
            <button onClick={() => setQuote(null)}>Close</button>
          </div>
        </div>
      )}

      {/* Member 6: Notifications */}
      {notice && <p role="status">{notice}</p>}

      {/* Member 6: Command and Error Console */}
      <section style={{ marginTop: 20 }}>
        <h3>Command / Error Console</h3>
        <button onClick={() => setShowConsole(!showConsole)}>
          {showConsole ? "Hide Console" : "Show Console"}
        </button>{" "}
        {showConsole && (
          <button onClick={() => setMessages([])}>Clear Console</button>
        )}
        {showConsole && (
          <pre
            style={{
              background: "#111",
              color: "#fff",
              padding: 14,
              borderRadius: 8,
              minHeight: 100,
              whiteSpace: "pre-wrap",
            }}
          >
            {messages.length ? messages.join("\n") : "No commands yet."}
          </pre>
        )}
      </section>
    </main>
  );
}
