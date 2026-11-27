import type { RestaurantCatalog as OrderRestaurantCatalog } from "./ord/catalog.ts";

export type RestaurantStatus = "open" | "paused" | "closed";
export type MenuItemStatus = "available" | "sold_out";

// real-world coordinates (degrees). They let DLV compare restaurant and courier locations for the nearest-courier rule, and DASH draw them on the map
// do not use grid position aka x and y liek in the previous iteration, otherwise the map gets angry, do not make the map angry, it knows where you live
// it needs to be between -90 and 90 for lat, and -180 and 180 for lng
export type Position = { lat: number; lng: number };

export type MenuItem = {
  id: string;
  name: string;
  price: number;
  status: MenuItemStatus;
};

export type Restaurant = {
  id: string;
  name: string;
  type: string;
  status: RestaurantStatus;
  position: Position; // for the great-circle distance
  staffEmails: string[];
  menu: MenuItem[];
};

export type User = { email: string; role: string };

export interface RestaurantCatalog {
  listRestaurants(): Restaurant[];
  getRestaurant(id: string): Restaurant | undefined;
  findRestaurantByStaff(email: string): Restaurant | undefined;
  findItem(
    restaurantId: string | undefined,
    idOrName: string,
  ): { restaurant: Restaurant; item: MenuItem } | undefined;
}

export class CatalogStore implements RestaurantCatalog, OrderRestaurantCatalog {
  private seed: Restaurant[];

  constructor(private restaurants: Restaurant[]) {
    this.seed = structuredClone(restaurants); // untouched copy of the starting state, used by reset()
  }

  // back to the seeded restaurants: statuses, menu edits and sold-out flags are all restored.
  // the same array is refilled in place, so everything holding this store keeps working
  reset(): void {
    this.restaurants.splice(
      0,
      this.restaurants.length,
      ...structuredClone(this.seed),
    );
  }

  listRestaurants(): Restaurant[] {
    return this.restaurants;
  }

  addRestaurant(
    name: string,
    position: Position,
    staffEmails: string[],
  ): Restaurant {
    if (typeof name !== "string" || !name.trim())
      throw new Error("Restaurant name is required.");
    const { lat, lng } = position ?? ({} as Position);
    if (
      typeof lat !== "number" ||
      !Number.isFinite(lat) ||
      Math.abs(lat) > 90 ||
      typeof lng !== "number" ||
      !Number.isFinite(lng) ||
      Math.abs(lng) > 180
    )
      throw new Error("The restaurant needs a valid location.");
    const next =
      Math.max(0, ...this.restaurants.map((r) => Number(r.id.slice(1)))) + 1;
    const restaurant: Restaurant = {
      id: `r${next}`,
      name: name.trim(),
      type: "fine_dining",
      status: "open",
      position: { lat, lng },
      staffEmails: staffEmails.map((email) => email.trim().toLowerCase()),
      menu: [],
    };
    this.restaurants.push(restaurant);
    return restaurant;
  }

  getRestaurant(id: string): Restaurant | undefined {
    return this.restaurants.find((restaurant) => restaurant.id === id);
  }

  findRestaurantByStaff(email: string): Restaurant | undefined {
    return this.restaurants.find((restaurant) =>
      restaurant.staffEmails.includes(email.toLowerCase()),
    );
  }

  findItem(restaurantId: string | undefined, idOrName: string) {
    const key = idOrName.trim().toLowerCase();
    const candidates = restaurantId
      ? this.restaurants.filter((r) => r.id === restaurantId)
      : this.restaurants;
    for (const restaurant of candidates) {
      const item = restaurant.menu.find(
        (item) =>
          item.id.toLowerCase() === key || item.name.toLowerCase() === key,
      );
      if (item) return { restaurant, item };
    }
    return undefined;
  }
}

export class RestaurantService {
  constructor(private store: CatalogStore) {}

  list(): Restaurant[] {
    return this.store.listRestaurants();
  }

  get(id: string): Restaurant {
    const restaurant = this.store.getRestaurant(id);
    if (!restaurant) throw new Error("Restaurant not found.");
    return restaurant;
  }

  browseMenu(restaurantId?: string) {
    if (restaurantId) {
      const restaurant = this.get(restaurantId);
      if (restaurant.status !== "open")
        throw new Error("Restaurant is not open.");
      return restaurant.menu.map((item) => ({
        ...item,
        restaurantId: restaurant.id,
        restaurantName: restaurant.name,
      }));
    }

    const open = this.store
      .listRestaurants()
      .filter((restaurant) => restaurant.status === "open");
    return open.flatMap((restaurant) =>
      restaurant.menu.map((item) => ({
        ...item,
        restaurantId: restaurant.id,
        restaurantName: restaurant.name,
      })),
    );
  }

  addItem(restaurantId: string, name: string, price: number) {
    const restaurant = this.get(restaurantId);
    if (!name?.trim()) throw new Error("Item name is required.");
    if (typeof price !== "number" || price < 0)
      throw new Error("Price must be 0 or more.");
    const item: MenuItem = {
      id:
        "m" +
        (Date.now().toString(36) + Math.random().toString(36).slice(2, 6)),
      name: name.trim(),
      price,
      status: "available",
    };
    restaurant.menu.push(item);
    return item;
  }

  editItem(
    restaurantId: string,
    itemId: string,
    name?: string,
    price?: number,
  ) {
    const restaurant = this.get(restaurantId);
    const item = restaurant.menu.find((entry) => entry.id === itemId);
    if (!item) throw new Error("Menu item not found.");
    if (name !== undefined) {
      if (!name.trim()) throw new Error("Item name is required.");
      item.name = name.trim();
    }
    if (price !== undefined) {
      if (typeof price !== "number" || price < 0)
        throw new Error("Price must be 0 or more.");
      item.price = price;
    }
    return item;
  }

  setItemStatus(restaurantId: string, itemId: string, status: MenuItemStatus) {
    if (status !== "available" && status !== "sold_out")
      throw new Error("Status must be available or sold_out.");
    const restaurant = this.get(restaurantId);
    const item = restaurant.menu.find((entry) => entry.id === itemId);
    if (!item) throw new Error("Menu item not found.");
    item.status = status;
    return item;
  }

  setRestaurantStatus(restaurantId: string, status: RestaurantStatus) {
    if (status !== "open" && status !== "paused" && status !== "closed") {
      throw new Error("Status must be open, paused or closed.");
    }
    const restaurant = this.get(restaurantId);
    restaurant.status = status;
    return restaurant;
  }
}

export function createGuardedRestaurantService(
  store: CatalogStore,
  user: User,
): RestaurantService {
  const real = new RestaurantService(store);

  return new Proxy(real, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== "function") return value;

      return (...args: unknown[]) => {
        if (
          prop === "addItem" ||
          prop === "editItem" ||
          prop === "setItemStatus"
        ) {
          const restaurantId = args[0] as string;
          assertCanManageMenu(store, user, restaurantId);
        }
        if (prop === "setRestaurantStatus") {
          const restaurantId = args[0] as string;
          assertCanSetRestaurantStatus(store, user, restaurantId);
        }
        return (value as (...a: unknown[]) => unknown).apply(target, args);
      };
    },
  });
}

function assertCanManageMenu(
  store: CatalogStore,
  user: User,
  restaurantId: string,
) {
  if (user.role === "operator") return;
  if (user.role !== "restaurant")
    throw new Error("Only restaurant staff can change the menu.");
  const restaurant = store.getRestaurant(restaurantId);
  if (!restaurant) throw new Error("Restaurant not found.");
  if (!restaurant.staffEmails.includes(user.email.toLowerCase())) {
    throw new Error("You can only manage your own restaurant menu.");
  }
}

function assertCanSetRestaurantStatus(
  store: CatalogStore,
  user: User,
  restaurantId: string,
) {
  if (user.role === "operator") return;
  if (user.role !== "restaurant")
    throw new Error(
      "Only restaurant staff or operators can change restaurant status.",
    );
  const restaurant = store.getRestaurant(restaurantId);
  if (!restaurant) throw new Error("Restaurant not found.");
  if (!restaurant.staffEmails.includes(user.email.toLowerCase())) {
    throw new Error("You can only change your own restaurant status.");
  }
}
