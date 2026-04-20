// server.js — workout-app sync backend
// Endpoints:
//   GET  /health            → liveness
//   GET  /data/:userKey     → { data, updatedAt } or 404
//   PUT  /data/:userKey     → upsert { data }, returns { ok, updatedAt }
// No auth: userKey is a long non-guessable string hardcoded in the client.
// Keep the URL private and you're fine.

const express = require('express');
const cors = require('cors');
const { Pool } = require('pg');

const app = express();
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL && process.env.DATABASE_URL.includes('localhost') ? false : { rejectUnauthorized: false },
});

app.use(express.json({ limit: '5mb' }));
app.use(cors({
  origin: true,
  methods: ['GET', 'PUT', 'OPTIONS'],
  allowedHeaders: ['Content-Type'],
}));

async function ensureSchema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS workout_data (
      user_key TEXT PRIMARY KEY,
      data JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}

function validUserKey(k) {
  return typeof k === 'string' && /^[a-zA-Z0-9_-]{16,128}$/.test(k);
}

app.get('/health', (_req, res) => res.json({ ok: true, ts: new Date().toISOString() }));

app.get('/data/:userKey', async (req, res) => {
  const { userKey } = req.params;
  if (!validUserKey(userKey)) return res.status(400).json({ error: 'invalid_user_key' });
  try {
    const { rows } = await pool.query('SELECT data, updated_at FROM workout_data WHERE user_key = $1', [userKey]);
    if (rows.length === 0) return res.status(404).json({ error: 'not_found' });
    res.json({ data: rows[0].data, updatedAt: rows[0].updated_at });
  } catch (err) {
    console.error('[GET /data] error:', err);
    res.status(500).json({ error: 'server_error' });
  }
});

app.put('/data/:userKey', async (req, res) => {
  const { userKey } = req.params;
  if (!validUserKey(userKey)) return res.status(400).json({ error: 'invalid_user_key' });
  const body = req.body;
  if (!body || typeof body !== 'object' || !body.data) {
    return res.status(400).json({ error: 'missing_data' });
  }
  try {
    const { rows } = await pool.query(
      `INSERT INTO workout_data (user_key, data, updated_at) VALUES ($1, $2, NOW())
       ON CONFLICT (user_key) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()
       RETURNING updated_at`,
      [userKey, body.data]
    );
    res.json({ ok: true, updatedAt: rows[0].updated_at });
  } catch (err) {
    console.error('[PUT /data] error:', err);
    res.status(500).json({ error: 'server_error' });
  }
});

const PORT = process.env.PORT || 3000;
ensureSchema()
  .then(() => app.listen(PORT, () => console.log(`workout-app-api listening on ${PORT}`)))
  .catch(err => { console.error('schema init failed:', err); process.exit(1); });
