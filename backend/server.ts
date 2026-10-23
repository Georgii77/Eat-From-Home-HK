import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { readFileSync } from 'node:fs';
import { RegService, type NewUser } from './reg.ts';
import { getDb } from './db.ts';

const users = JSON.parse(readFileSync(new URL('./users.json', import.meta.url), 'utf8')) as NewUser[];
const reg = new RegService(users);
const app = express();
app.use(cors());
app.use(express.json());

// db ping — no login required (setup check)
app.get('/api/db', async (_req, res) => {
  try {
    const { error, count } = await getDb().from('account').select('*', { count: 'exact', head: true });
    if (error) throw error;
    res.json({ ok: true, accounts: count ?? 0 });
  } catch (error) {
    res.status(400).json({ error: (error as Error).message });
  }
});

app.post('/api/register', (req, res) => { //api for creating account (registration)
  try {
    res.status(201).json(reg.register(req.body.name, req.body.email, req.body.password));
  } catch (error) {
    res.status(400).json({ error: (error as Error).message });
  }
});

app.post('/api/login', (req, res) => { //api for logging in from already existing account (simple basic login)
  try {
    res.json(reg.login(req.body.email, req.body.password));
  } catch (error) {
    res.status(400).json({ error: (error as Error).message });
  }
});


// note just in case any of you are confused: `.locals` is to store data temporarily that can be accessed by other modules so that other modules can check the user's role
app.use('/api', (req, res, next) => {
  const token = req.headers.authorization?.replace('Bearer ', '') || '';
  const user = reg.getUser(token);
  if (!user) {
    res.status(400).json({ error: 'Please log in.' });
    return;
  }
  res.locals.token = token; 
  res.locals.user = user; // this ensure thatt other modules can check the user's role (user roles is visible to other modules)
  next(); //moves to next endpoont
});

app.get('/api/profile', (_req, res) => res.json(res.locals.user)); // in case of confusion, the underscore in '_req' is to inndicate that the param isnt being used, but i still kept it for convention and consistency purposes

app.put('/api/profile', (req, res) => {
  try {
    res.json(reg.changeName(res.locals.token, req.body.name));
  } catch (error) {
    res.status(400).json({ error: (error as Error).message });
  }
});

app.post('/api/logout', (_req, res) => {// in case of confusion, the underscore in '_req' is to inndicate that the param isnt being used, but i still kept it for convention and consistency purposes
  reg.logout(res.locals.token);
  res.json({ message: 'Logged out.' });
});

app.post('/api/users', (req, res) => {
  try {
    res.status(201).json(reg.addStaff(res.locals.token, req.body));
  } catch (error) {
    res.status(400).json({ error: (error as Error).message });
  }
});


// TO BE IMPLEMENTED LATER (beloew is jsut a tiny exmaple but whoever is responsible of implementing the menu stuff, you gotta change it)
app.get('/api/menu', (req, res) => {
  res.json([{ name: 'Filet Mignon', price: 55 }]);
});


app.listen(3001, () => console.log('LeChef REG: http://localhost:3001'));