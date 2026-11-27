import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { Buffer } from "node:buffer";

export type Role = "customer" | "restaurant" | "courier" | "operator";

export type Address = { text: string; lat: number; lng: number };
export type NewUser = {
  name: string;
  email: string;
  password: string;
  role: Role;
  address?: Address;
};

type User = {
  name: string;
  email: string;
  passwordHash: string;
  role: Role;
  address?: Address;
};

function parseAddress(value: unknown): Address {
  const given = (value ?? {}) as Partial<Address>;
  const text = typeof given.text === "string" ? given.text.trim() : "";
  if (!text || text.length > 200)
    throw new Error("Enter a delivery address (up to 200 characters).");
  const { lat, lng } = given;
  if (
    typeof lat !== "number" ||
    !Number.isFinite(lat) ||
    Math.abs(lat) > 90 ||
    typeof lng !== "number" ||
    !Number.isFinite(lng) ||
    Math.abs(lng) > 180
  ) {
    throw new Error("The address needs a valid location on the map.");
  }
  return { text, lat, lng };
}
const roles: Role[] = ["customer", "restaurant", "courier", "operator"];

//inspired by AIs recommendation of using this method, which basically stores a salted hash instead of a real password

function hashPassword(password: string, salt: string): string {
  return scryptSync(password, salt, 32).toString("hex");
}
function checkPassword(password: string, saved: string): boolean {
  const [salt, hash] = saved.split(":");
  const actual = hashPassword(password, salt);
  return timingSafeEqual(Buffer.from(hash, "hex"), Buffer.from(actual, "hex"));
}

//this is the Singleton pattern (pattern #1) ( server shares one session manager)
export class SessionManager {
  private static instance = new SessionManager();
  private sessions = new Map<string, string>(); // token -> email
  private constructor() {}

  static getInstance(): SessionManager {
    return SessionManager.instance;
  }

  start(email: string): string {
    const token = randomBytes(16).toString("hex");
    this.sessions.set(token, email);
    return token;
  }

  getEmail(token: string): string | undefined {
    return this.sessions.get(token);
  }

  end(token: string): void {
    this.sessions.delete(token);
  }
}

export class RegService {
  private users: User[] = [];
  private sessions = SessionManager.getInstance();

  constructor(initialUsers: NewUser[]) {
    for (const user of initialUsers) {
      this.addUser(
        user.name,
        user.email,
        user.password,
        user.role,
        user.address,
      );
    }
  }

  private addUser(
    name: string,
    email: string,
    password: string,
    role: Role,
    address?: Address,
  ) {
    if (
      !name?.trim() ||
      !email?.includes("@") ||
      !password ||
      password.length < 8
    ) {
      throw new Error(
        "Enter a name, email and password (8 or more characters).",
      );
    }
    if (!roles.includes(role)) throw new Error("Invalid role.");
    email = email.trim().toLowerCase();
    if (this.users.some((user) => user.email === email))
      throw new Error("Email already exists.");

    const salt = randomBytes(16).toString("hex");
    const user: User = {
      name: name.trim(),
      email,
      passwordHash: `${salt}:${hashPassword(password, salt)}`,
      role,
      ...(address ? { address: parseAddress(address) } : {}),
    };
    this.users.push(user);
    return this.publicUser(user);
  }

  private publicUser(user: User) {
    return {
      name: user.name,
      email: user.email,
      role: user.role,
      ...(user.address ? { address: { ...user.address } } : {}),
    };
  }

  // customers set where their orders are delivered; DASH shows it on the map and couriers read it once they carry the order
  setAddress(token: string, address: unknown) {
    const email = this.sessions.getEmail(token);
    const user = this.users.find((user) => user.email === email);
    if (!user) throw new Error("Please log in.");
    if (user.role !== "customer")
      throw new Error("Only customers have a delivery address.");
    user.address = parseAddress(address);
    return this.publicUser(user);
  }

  roleOf(email: string): Role | undefined {
    return this.users.find(
      (user) => user.email === email.trim().toLowerCase(),
    )?.role;
  }

  addressOf(email: string): Address | undefined {
    const address = this.users.find(
      (user) => user.email === email.trim().toLowerCase(),
    )?.address;
    return address ? { ...address } : undefined;
  }

  register(name: string, email: string, password: string, role?: string) {
    if (role && role !== "customer" && role !== "courier") throw new Error("Invalid role.");
    return this.addUser(name, email, password, role === "courier" ? "courier" : "customer");
  }

  login(email: string, password: string) {
    const user = this.users.find(
      (user) => user.email === email?.trim().toLowerCase(),
    );
    if (!user || !password || !checkPassword(password, user.passwordHash)) {
      throw new Error("Incorrect email or password.");
    }
    return {
      token: this.sessions.start(user.email),
      user: this.publicUser(user),
    };
  }

  getUser(token: string) {
    const email = this.sessions.getEmail(token);
    const user = this.users.find((user) => user.email === email);
    return user ? this.publicUser(user) : undefined;
  }

  changeName(token: string, name: string) {
    const email = this.sessions.getEmail(token);
    const user = this.users.find((user) => user.email === email);
    if (!user) throw new Error("Please log in.");
    if (!name?.trim()) throw new Error("Name cannot be empty.");
    user.name = name.trim();
    return this.publicUser(user);
  }

  addStaff(token: string, user: NewUser) {
    if (this.getUser(token)?.role !== "operator")
      throw new Error("Only operators can add accounts.");
    return this.addUser(
      user.name,
      user.email,
      user.password,
      user.role,
      user.address,
    );
  }

  logout(token: string): void {
    this.sessions.end(token);
  }
}
