const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const SPECIES = ['dog', 'cat', 'other'];
const MAX_BODY = 1.5 * 1024 * 1024;

const db = new DatabaseSync(process.env.DB_PATH || path.join(__dirname, 'data.db'));
db.exec(`
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('person', 'shelter')),
    city TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id)
  );
  CREATE TABLE IF NOT EXISTS pets (
    id INTEGER PRIMARY KEY,
    owner_id INTEGER NOT NULL REFERENCES users(id),
    name TEXT NOT NULL,
    species TEXT NOT NULL CHECK (species IN ('dog', 'cat', 'other')),
    age TEXT NOT NULL,
    city TEXT NOT NULL,
    description TEXT NOT NULL,
    photo TEXT,
    adopted INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS swipes (
    user_id INTEGER NOT NULL REFERENCES users(id),
    pet_id INTEGER NOT NULL REFERENCES pets(id),
    liked INTEGER NOT NULL,
    PRIMARY KEY (user_id, pet_id)
  );
`);

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  return salt + ':' + crypto.scryptSync(password, salt, 32).toString('hex');
}

function checkPassword(password, stored) {
  const [salt] = stored.split(':');
  return crypto.timingSafeEqual(Buffer.from(hashPassword(password, salt)), Buffer.from(stored));
}

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

function seed() {
  if (db.prepare('SELECT COUNT(*) AS n FROM users').get().n > 0) return;
  const addUser = db.prepare('INSERT INTO users (name, email, password, kind, city) VALUES (?, ?, ?, ?, ?)');
  const addPet = db.prepare(
    'INSERT INTO pets (owner_id, name, species, age, city, description) VALUES (?, ?, ?, ?, ?, ?)'
  );
  const password = hashPassword('demo1234');
  const shelter = addUser.run('Happy Tails Shelter', 'shelter@example.com', password, 'shelter', 'Nicosia').lastInsertRowid;
  const person = addUser.run('Maria', 'maria@example.com', password, 'person', 'Limassol').lastInsertRowid;
  const pets = [
    [shelter, 'Biscuit', 'dog', '2 years', 'Nicosia', 'Gentle mixed breed who loves long walks and belly rubs. Good with kids.'],
    [shelter, 'Luna', 'cat', '8 months', 'Nicosia', 'Curious and playful. Found as a stray kitten, now fully vaccinated.'],
    [shelter, 'Rocky', 'dog', '5 years', 'Nicosia', 'Calm older boy. House trained, walks nicely on a lead.'],
    [shelter, 'Pepper', 'cat', '3 years', 'Nicosia', 'Independent lap cat. Prefers a quiet home without dogs.'],
    [shelter, 'Clover', 'other', '1 year', 'Nicosia', 'Friendly rabbit, litter trained, loves fresh greens.'],
    [person, 'Milo', 'dog', '4 months', 'Limassol', 'One of five puppies from our dog. Energetic and very cuddly.'],
    [person, 'Olive', 'cat', '2 years', 'Limassol', 'We are moving abroad and cannot take her. Sweet and sociable.'],
    [person, 'Kiwi', 'other', '6 months', 'Limassol', 'Hand-raised budgie who whistles back at you. Cage included.'],
  ];
  for (const pet of pets) addPet.run(...pet);
}
seed();

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new HttpError(413, 'Request too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {});
      } catch {
        reject(new HttpError(400, 'Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function text(value, label, max) {
  if (typeof value !== 'string' || !value.trim()) throw new HttpError(400, `${label} is required`);
  if (value.length > max) throw new HttpError(400, `${label} is too long`);
  return value.trim();
}

function sessionToken(req) {
  const match = /(?:^|;\s*)session=([a-f0-9]+)/.exec(req.headers.cookie || '');
  return match && match[1];
}

function currentUser(req) {
  const token = sessionToken(req);
  if (!token) return null;
  return db
    .prepare(
      `SELECT u.id, u.name, u.email, u.kind, u.city FROM sessions s
       JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`
    )
    .get(sha256(token));
}

function requireUser(req) {
  const user = currentUser(req);
  if (!user) throw new HttpError(401, 'Please log in');
  return user;
}

function startSession(res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token_hash, user_id) VALUES (?, ?)').run(sha256(token), userId);
  res.setHeader('Set-Cookie', `session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000`);
}

const routes = {
  'POST /api/signup': async (req, res) => {
    const body = await readJson(req);
    const name = text(body.name, 'Name', 80);
    const email = text(body.email, 'Email', 200).toLowerCase();
    const city = text(body.city, 'City', 80);
    if (!/^\S+@\S+\.\S+$/.test(email)) throw new HttpError(400, 'Enter a valid email');
    if (typeof body.password !== 'string' || body.password.length < 8) {
      throw new HttpError(400, 'Password must be at least 8 characters');
    }
    if (!['person', 'shelter'].includes(body.kind)) throw new HttpError(400, 'Choose person or shelter');
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) {
      throw new HttpError(409, 'That email already has an account');
    }
    const id = db
      .prepare('INSERT INTO users (name, email, password, kind, city) VALUES (?, ?, ?, ?, ?)')
      .run(name, email, hashPassword(body.password), body.kind, city).lastInsertRowid;
    startSession(res, id);
    return { id, name, email, kind: body.kind, city };
  },

  'POST /api/login': async (req, res) => {
    const body = await readJson(req);
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(String(body.email || '').trim().toLowerCase());
    if (!user || !checkPassword(String(body.password || ''), user.password)) {
      throw new HttpError(401, 'Wrong email or password');
    }
    startSession(res, user.id);
    return { id: user.id, name: user.name, email: user.email, kind: user.kind, city: user.city };
  },

  'POST /api/logout': async (req, res) => {
    const token = sessionToken(req);
    if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
    res.setHeader('Set-Cookie', 'session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
    return {};
  },

  'GET /api/me': async (req) => currentUser(req),

  // Pets the user has not swiped on yet, excluding their own listings.
  'GET /api/deck': async (req, res, url) => {
    const user = requireUser(req);
    const species = url.searchParams.get('species');
    const filter = SPECIES.includes(species) ? 'AND p.species = ?' : '';
    const params = SPECIES.includes(species) ? [user.id, user.id, species] : [user.id, user.id];
    return db
      .prepare(
        `SELECT p.id, p.name, p.species, p.age, p.city, p.description, p.photo,
                u.name AS owner_name, u.kind AS owner_kind
         FROM pets p JOIN users u ON u.id = p.owner_id
         WHERE p.adopted = 0 AND p.owner_id != ?
           AND p.id NOT IN (SELECT pet_id FROM swipes WHERE user_id = ?) ${filter}
         ORDER BY p.id DESC LIMIT 10`
      )
      .all(...params);
  },

  'POST /api/swipes': async (req) => {
    const user = requireUser(req);
    const body = await readJson(req);
    const pet = db.prepare('SELECT owner_id FROM pets WHERE id = ?').get(Number(body.petId));
    if (!pet) throw new HttpError(404, 'Pet not found');
    if (pet.owner_id === user.id) throw new HttpError(400, 'You cannot swipe on your own pet');
    db.prepare('INSERT OR REPLACE INTO swipes (user_id, pet_id, liked) VALUES (?, ?, ?)').run(
      user.id,
      Number(body.petId),
      body.liked ? 1 : 0
    );
    return {};
  },

  // Pets the user liked, with the lister's contact details.
  'GET /api/likes': async (req) => {
    const user = requireUser(req);
    return db
      .prepare(
        `SELECT p.id, p.name, p.species, p.age, p.city, p.description, p.photo, p.adopted,
                u.name AS owner_name, u.kind AS owner_kind, u.email AS owner_email
         FROM swipes s JOIN pets p ON p.id = s.pet_id JOIN users u ON u.id = p.owner_id
         WHERE s.user_id = ? AND s.liked = 1 ORDER BY s.rowid DESC`
      )
      .all(user.id);
  },

  'POST /api/pets': async (req) => {
    const user = requireUser(req);
    const body = await readJson(req);
    const name = text(body.name, 'Name', 60);
    const age = text(body.age, 'Age', 30);
    const city = text(body.city, 'City', 80);
    const description = text(body.description, 'Description', 600);
    if (!SPECIES.includes(body.species)) throw new HttpError(400, 'Choose a species');
    let photo = null;
    if (body.photo) {
      if (typeof body.photo !== 'string' || !/^data:image\/(jpeg|png|webp);base64,/.test(body.photo)) {
        throw new HttpError(400, 'Photo must be an image');
      }
      photo = body.photo;
    }
    const id = db
      .prepare('INSERT INTO pets (owner_id, name, species, age, city, description, photo) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(user.id, name, body.species, age, city, description, photo).lastInsertRowid;
    return { id };
  },

  // The user's own listings, each with the people who liked it.
  'GET /api/pets/mine': async (req) => {
    const user = requireUser(req);
    const pets = db
      .prepare('SELECT id, name, species, age, city, description, photo, adopted FROM pets WHERE owner_id = ? ORDER BY id DESC')
      .all(user.id);
    const interested = db.prepare(
      `SELECT u.name, u.email, u.city FROM swipes s JOIN users u ON u.id = s.user_id
       WHERE s.pet_id = ? AND s.liked = 1 ORDER BY s.rowid DESC`
    );
    return pets.map((pet) => ({ ...pet, interested: interested.all(pet.id) }));
  },

  'POST /api/pets/adopted': async (req) => {
    const user = requireUser(req);
    const body = await readJson(req);
    const result = db
      .prepare('UPDATE pets SET adopted = ? WHERE id = ? AND owner_id = ?')
      .run(body.adopted ? 1 : 0, Number(body.petId), user.id);
    if (!result.changes) throw new HttpError(404, 'Pet not found');
    return {};
  },
};

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' };

function serveStatic(pathname, res) {
  const file = path.join(PUBLIC_DIR, pathname === '/' ? 'index.html' : pathname);
  if (!file.startsWith(PUBLIC_DIR + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404).end('Not found');
    return;
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (!url.pathname.startsWith('/api/')) return serveStatic(decodeURIComponent(url.pathname), res);
    try {
      const route = routes[`${req.method} ${url.pathname}`];
      if (!route) throw new HttpError(404, 'Not found');
      const result = await route(req, res, url);
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(result ?? null));
    } catch (err) {
      if (!(err instanceof HttpError)) console.error(err);
      res
        .writeHead(err.status || 500, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ error: err instanceof HttpError ? err.message : 'Something went wrong' }));
    }
  })
  .listen(PORT, () => console.log(`Pet Match running at http://localhost:${PORT}`));
