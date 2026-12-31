import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { check, text } from './validation.js';

const deriveKey = promisify(scrypt);
const ttl = 7 * 24 * 60 * 60 * 1000;
const digest = (token) => createHash('sha256').update(token).digest('hex');
const salt = () => randomBytes(16).toString('hex');

function credentials({ email, password } = {}, minimum = 8) {
  const address = text(email, 'Email', 254, 3).toLowerCase();
  check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address), 400, 'Enter a valid email address.');
  check(
    typeof password === 'string' && [...password].length >= minimum && [...password].length <= 128,
    400,
    `Password must be ${minimum}–128 characters.`,
  );
  return { email: address, password };
}

let active = 0;
async function derive(password, value = salt()) {
  // Keep the memory cost of simultaneous password derivations bounded on small instances.
  check(active < 2, 503, 'Sign-in is busy. Please try again shortly.');
  active++;
  try {
    const key = await deriveKey(password, value, 32, { N: 32768, maxmem: 48 * 1024 * 1024 });
    return `scrypt-v1:${value}:${key.toString('hex')}`;
  } finally {
    active--;
  }
}

async function matches(password, stored) {
  const candidate = await derive(password, stored?.split(':')[1]);
  return stored && timingSafeEqual(Buffer.from(candidate), Buffer.from(stored));
}

// Only the configured administrator can sign in with elevated permissions. Rotating
// credentials revokes previous sessions. Never upgrade an existing customer by email.
async function provision(db, adminEmail, adminPassword) {
  if (!adminEmail && !adminPassword) return null;
  const { email, password } = credentials({ email: adminEmail, password: adminPassword }, 12);
  const [account] = await db.query('SELECT * FROM risen_users WHERE email = $1', [email]);
  if (account && !account.is_admin) throw new Error('Choose a separate administrator email.');
  if (account && (await matches(password, account.password_hash))) return email;
  const hash = await derive(password);
  await db.transaction(async (query) => {
    if (account) {
      await query('UPDATE risen_users SET password_hash = $1 WHERE id = $2', [hash, account.id]);
      await query('DELETE FROM risen_sessions WHERE user_id = $1', [account.id]);
    } else {
      await query('INSERT INTO risen_users(name,email,password_hash,is_admin) VALUES($1,$2,$3,1)', [
        'Administrator',
        email,
        hash,
      ]);
    }
  });
  return email;
}

function identity(row) {
  return { id: row.id, name: row.name, email: row.email, isAdmin: Boolean(row.is_admin) };
}

export function signedIn(req, res, next) {
  check(req.user, 401, 'Sign in to continue.');
  next();
}

export function admin(req, res, next) {
  check(req.user?.isAdmin, 403, 'Administrator access required.');
  next();
}

export async function mountAuth(router, db, options, session) {
  const adminEmail = await provision(db, options.adminEmail, options.adminPassword);
  const enabled = (row) => row && (!row.is_admin || row.email === adminEmail);
  const cookie = {
    path: '/api',
    httpOnly: true,
    sameSite: 'lax',
    secure: Boolean(options.secureCookies),
  };
  const key = 'risen_session';
  const counters = new Map();
  function rateLimit(req, res, next) {
    const now = Date.now();
    for (const [ip, entry] of counters) {
      if (now < entry.until) break;
      counters.delete(ip);
    }
    const entry = counters.get(req.ip) ?? { attempts: 0, until: now + 300000 };
    check(
      ++entry.attempts <= 20 && (counters.has(req.ip) || counters.size < 2000),
      429,
      'Too many attempts. Please try again in five minutes.',
    );
    counters.set(req.ip, entry);
    next();
  }

  router.use(async (req, res, next) => {
    const token = req.headers.cookie?.match(/(?:^|;\s*)risen_session=([\w-]{43})(?:;|$)/)?.[1];
    if (token) {
      req.sessionDigest = digest(token);
      const [row] = await db.query(
        `SELECT u.id, u.name, u.email, u.is_admin FROM risen_sessions s
         JOIN risen_users u ON u.id = s.user_id WHERE s.digest = $1 AND s.expires_at > $2`,
        [req.sessionDigest, Date.now()],
      );
      if (enabled(row)) req.user = identity(row);
    }
    next();
  });

  async function start(req, res, account, status = 200) {
    const token = randomBytes(32).toString('base64url');
    const now = Date.now();
    await db.transaction(async (query) => {
      await query('DELETE FROM risen_sessions WHERE expires_at <= $1 OR digest = $2', [
        now,
        req.sessionDigest ?? '',
      ]);
      await query('INSERT INTO risen_sessions(digest, user_id, expires_at) VALUES($1, $2, $3)', [
        digest(token),
        account.id,
        now + ttl,
      ]);
    });
    res.cookie(key, token, { ...cookie, maxAge: ttl });
    res.status(status).json(await session(identity(account)));
  }

  router.get('/session', async (req, res) => res.json(await session(req.user)));
  router.post('/signup', rateLimit, async (req, res) => {
    const { email, password } = credentials(req.body);
    const name = text(req.body.name, 'Name', 60, 1);
    const hash = await derive(password);
    const [row] = await db.query(
      `INSERT INTO risen_users(name,email,password_hash) VALUES($1,$2,$3)
       ON CONFLICT(email) DO NOTHING RETURNING id,name,email,is_admin`,
      [name, email, hash],
    );
    check(row, 409, 'An account already exists with this email.');
    await start(req, res, row, 201);
  });
  router.post('/signin', rateLimit, async (req, res) => {
    const { email, password } = credentials(req.body);
    const [row] = await db.query('SELECT * FROM risen_users WHERE email = $1', [email]);
    check((await matches(password, row?.password_hash)) && enabled(row), 401, 'Incorrect email or password.');
    await start(req, res, row);
  });
  router.post('/logout', async (req, res) => {
    if (req.sessionDigest)
      await db.query('DELETE FROM risen_sessions WHERE digest = $1', [req.sessionDigest]);
    res.clearCookie(key, cookie).sendStatus(204);
  });
}
