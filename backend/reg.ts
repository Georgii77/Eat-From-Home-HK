import { randomBytes, scryptSync, timingSafeEqual} from 'node:crypto';
import { Buffer } from 'node:buffer';

export type Role = 'customer' | 'restaurant' | 'courier' | 'operator';
export type NewUser = { name: string; email: string; password: string; role: Role };

type User = { name: string; email: string; passwordHash: string; role: Role };
const roles: Role[] = ['customer', 'restaurant', 'courier', 'operator'];



//inspired by AIs recommendation of using this method, which basically stores a salted hash instead of a real password

function hashPassword(password: string, salt: string): string { 
  return scryptSync(password, salt, 32).toString('hex');
}
function checkPassword(password: string, saved: string): boolean {
  const [salt, hash] = saved.split(':');
  const actual = hashPassword(password, salt);
  return timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(actual, 'hex'));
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
    const token = randomBytes(16).toString('hex');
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
      this.addUser(user.name, user.email, user.password, user.role);
    }
  }

  private addUser(name: string, email: string, password: string, role: Role) {
    if (!name?.trim() || !email?.includes('@') || !password || password.length < 8) {
      throw new Error('Enter a name, email and password (8 or more characters).');
    }
    if (!roles.includes(role)) throw new Error('Invalid role.');
    email = email.trim().toLowerCase();
    if (this.users.some(user => user.email === email)) throw new Error('Email already exists.');

    const salt = randomBytes(16).toString('hex');
    const user: User = { name: name.trim(), email, passwordHash: `${salt}:${hashPassword(password, salt)}`, role };
    this.users.push(user);
    return this.publicUser(user);
  }

  private publicUser(user: User) {
    return { name: user.name, email: user.email, role: user.role };
  }

  register(name: string, email: string, password: string) {
    return this.addUser(name, email, password, 'customer');
  }

  login(email: string, password: string) {
    const user = this.users.find(user => user.email === email?.trim().toLowerCase());
    if (!user || !password || !checkPassword(password, user.passwordHash)) {
      throw new Error('Incorrect email or password.');
    }
    return { token: this.sessions.start(user.email), user: this.publicUser(user) };
  }

  getUser(token: string) {
    const email = this.sessions.getEmail(token);
    const user = this.users.find(user => user.email === email);
    return user ? this.publicUser(user) : undefined;
  }

  changeName(token: string, name: string) {
    const email = this.sessions.getEmail(token);
    const user = this.users.find(user => user.email === email);
    if (!user) throw new Error('Please log in.');
    if (!name?.trim()) throw new Error('Name cannot be empty.');
    user.name = name.trim();
    return this.publicUser(user);
  }

  addStaff(token: string, user: NewUser) {
    if (this.getUser(token)?.role !== 'operator') throw new Error('Only operators can add accounts.');
    return this.addUser(user.name, user.email, user.password, user.role);
  }

  logout(token: string): void {
    this.sessions.end(token);
  }
}