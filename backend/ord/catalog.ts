// the order part only needs to READ restaurants and menu items, so i made a small interface for it.
// member 3 (restaurant/menu) can make their own class that implements RestaurantCatalog
// and pass it to OrderService, and none of the order code has to change.

export type RestaurantStatus = 'open' | 'paused' | 'closed';
export type MenuItemStatus = 'available' | 'sold_out';

export type MenuItem = { id: string; name: string; price: number; status: MenuItemStatus };

export type Restaurant = {
  id: string;
  name: string;
  status: RestaurantStatus;
  staffEmails: string[]; // restaurant accounts that can manage this restaurant's orders
  menu: MenuItem[];
};

export interface RestaurantCatalog {
  listRestaurants(): Restaurant[];
  getRestaurant(id: string): Restaurant | undefined;
  findRestaurantByStaff(email: string): Restaurant | undefined;
  // finds an item by id or name (not case sensitive). if restaurantId is given it only looks in that restaurant
  findItem(restaurantId: string | undefined, idOrName: string): { restaurant: Restaurant; item: MenuItem } | undefined;
}

// basic version that just keeps the restaurants from catalog.json in memory
export class SeedCatalog implements RestaurantCatalog {
  constructor(private restaurants: Restaurant[]) {}

  listRestaurants(): Restaurant[] { return this.restaurants; }

  getRestaurant(id: string): Restaurant | undefined {
    return this.restaurants.find(restaurant => restaurant.id === id);
  }

  findRestaurantByStaff(email: string): Restaurant | undefined {
    return this.restaurants.find(restaurant => restaurant.staffEmails.includes(email.toLowerCase()));
  }

  findItem(restaurantId: string | undefined, idOrName: string) {
    const key = idOrName.trim().toLowerCase();
    const candidates = restaurantId ? this.restaurants.filter(r => r.id === restaurantId) : this.restaurants;
    for (const restaurant of candidates) {
      const item = restaurant.menu.find(item => item.id.toLowerCase() === key || item.name.toLowerCase() === key);
      if (item) return { restaurant, item };
    }
    return undefined;
  }
}
