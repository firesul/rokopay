// Persistencia PostgreSQL en Neon (con fallback seguro si DATABASE_URL no está configurada)
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

const connectionString = (process.env.DATABASE_URL || '').trim();
let pool = null;

if (connectionString) {
  pool = new Pool({
    connectionString,
    ssl: connectionString.includes('localhost') ? false : { rejectUnauthorized: false },
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 8000
  });
  pool.on('error', (err) => {
    console.error('Error inesperado en pool PostgreSQL:', err.message);
  });
}

async function initDb() {
  if (!pool) return false;
  const schemaPath = path.join(__dirname, '..', 'schema.sql');
  const sql = fs.readFileSync(schemaPath, 'utf8');
  await pool.query(sql);
  return true;
}

function isDbEnabled() {
  return Boolean(pool);
}

async function getRoom(slug) {
  if (!pool) return null;
  const { rows } = await pool.query(
    'SELECT slug, name, venue_type AS "venueType", normal_price::float AS "normalPrice", vip_price::float AS "vipPrice", admin_pin AS "adminPin", COALESCE(user_pin, \'\') AS "userPin", COALESCE(theme, \'{}\'::jsonb) AS theme, created_at AS "createdAt" FROM rooms WHERE slug = $1',
    [slug]
  );
  return rows[0] || null;
}

async function listRooms() {
  if (!pool) return [];
  const { rows } = await pool.query(
    `SELECT r.slug, r.name, r.venue_type AS "venueType", r.normal_price::float AS "normalPrice", r.vip_price::float AS "vipPrice", (COALESCE(r.user_pin, '') <> '') AS "hasUserPin", COALESCE(r.theme, '{}'::jsonb) AS theme, r.created_at AS "createdAt",
            COALESCE(SUM(CASE WHEN o.status = 'PAID' THEN o.amount ELSE 0 END), 0)::float AS "totalRevenue",
            COUNT(CASE WHEN o.status = 'PAID' THEN 1 END)::int AS "totalSongsPaid"
     FROM rooms r
     LEFT JOIN orders o ON o.room_slug = r.slug
     GROUP BY r.slug
     ORDER BY r.created_at DESC
     LIMIT 30`
  );
  return rows;
}

async function createRoom({ slug, name, venueType, normalPrice, vipPrice, adminPin, userPin = '', theme = {} }) {
  if (!pool) return null;
  const { rows } = await pool.query(
    `INSERT INTO rooms (slug, name, venue_type, normal_price, vip_price, admin_pin, user_pin, theme)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
     RETURNING slug, name, venue_type AS "venueType", normal_price::float AS "normalPrice", vip_price::float AS "vipPrice", (COALESCE(user_pin, '') <> '') AS "hasUserPin", COALESCE(theme, '{}'::jsonb) AS theme, created_at AS "createdAt"`,
    [slug, name, venueType, normalPrice, vipPrice, adminPin, userPin, JSON.stringify(theme || {})]
  );
  return rows[0];
}

async function updateRoomPricing(slug, { normalPrice, vipPrice }) {
  if (!pool) return null;
  const { rows } = await pool.query(
    `UPDATE rooms
     SET normal_price = $2, vip_price = $3
     WHERE slug = $1
     RETURNING slug, name, venue_type AS "venueType", normal_price::float AS "normalPrice", vip_price::float AS "vipPrice", COALESCE(theme, '{}'::jsonb) AS theme`,
    [slug, normalPrice, vipPrice]
  );
  return rows[0] || null;
}

async function updateRoomTheme(slug, theme) {
  if (!pool) return null;
  const { rows } = await pool.query(
    `UPDATE rooms
     SET theme = $2::jsonb
     WHERE slug = $1
     RETURNING slug, name, venue_type AS "venueType", COALESCE(theme, '{}'::jsonb) AS theme`,
    [slug, JSON.stringify(theme || {})]
  );
  return rows[0] || null;
}

async function insertPendingOrder(order) {
  if (!pool) return;
  const m = order.metadata || {};
  await pool.query(
    `INSERT INTO orders (
       id, room_slug, order_type, status, amount, concept, num_ref,
       song_id, title, artist, youtube_id, requested_by, priority, queue_status
     )
     VALUES ($1, $2, $3, 'PENDING', $4, $5, $6, $7, $8, $9, $10, $11, $12, 'NONE')
     ON CONFLICT (id) DO NOTHING`,
    [
      order.id,
      m.room || 'astralx',
      order.type || 'qr',
      Number(order.amount) || 0.01,
      order.concept || 'RokoPay',
      order.numRef || null,
      m.songId || null,
      m.title || 'Canción solicitada',
      m.artist || 'YouTube',
      m.youtubeId || '5w3Q6eC0R2E',
      m.requestedBy || 'Anónimo',
      m.priority === true || m.priority === 'true'
    ]
  );
}

function generateInvoiceFolio(orderId) {
  const d = new Date();
  const ymd = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
  const hash = crypto.createHash('sha1').update(String(orderId || Date.now())).digest('hex').slice(0, 6).toUpperCase();
  return `RP-${ymd}-${hash}`;
}

async function markOrderPaidDb({ id, roomSlug, transactionId, amount, queueStatus, metadata }) {
  if (!pool) return null;
  const m = metadata || {};
  const folio = generateInvoiceFolio(id);
  const { rows } = await pool.query(
    `INSERT INTO orders (
       id, room_slug, order_type, status, amount, concept, num_ref, transaction_id,
       song_id, title, artist, youtube_id, requested_by, priority, queue_status, paid_at,
       invoice_folio, reconciled, reconciled_at
     )
     VALUES ($1, $2, $3, 'PAID', $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, NOW(), $15, TRUE, NOW())
     ON CONFLICT (id) DO UPDATE SET
       status = 'PAID',
       transaction_id = COALESCE(EXCLUDED.transaction_id, orders.transaction_id),
       amount = EXCLUDED.amount,
       queue_status = CASE WHEN orders.queue_status = 'NONE' THEN EXCLUDED.queue_status ELSE orders.queue_status END,
       paid_at = COALESCE(orders.paid_at, NOW()),
       invoice_folio = COALESCE(orders.invoice_folio, EXCLUDED.invoice_folio),
       reconciled = TRUE,
       reconciled_at = COALESCE(orders.reconciled_at, NOW())
     RETURNING invoice_folio AS "invoiceFolio", reconciled, reconciled_at AS "reconciledAt"`,
    [
      id,
      roomSlug || m.room || 'astralx',
      m.orderType || 'qr',
      Number(amount) || 0.01,
      m.concept || `RokoPay: ${m.title || 'Canción'}`.slice(0, 40),
      m.numRef || null,
      transactionId || id,
      m.songId || null,
      m.title || 'Canción solicitada',
      m.artist || 'YouTube',
      m.youtubeId || '5w3Q6eC0R2E',
      m.requestedBy || 'Anónimo',
      m.priority === true || m.priority === 'true',
      queueStatus || 'WAITING',
      folio
    ]
  );
  return rows[0] || { invoiceFolio: folio, reconciled: true };
}

async function setQueueStatusDb(orderId, queueStatus) {
  if (!pool || !orderId) return;
  await pool.query('UPDATE orders SET queue_status = $2 WHERE id = $1', [orderId, queueStatus]);
}

async function clearRoomQueueDb(roomSlug) {
  if (!pool) return;
  await pool.query(
    `UPDATE orders SET queue_status = 'DONE' WHERE room_slug = $1 AND queue_status IN ('WAITING', 'PLAYING')`,
    [roomSlug]
  );
}

async function loadRoomSnapshot(roomSlug) {
  if (!pool) return null;
  const room = await getRoom(roomSlug);
  if (!room) return null;

  const { rows: activeRows } = await pool.query(
    `SELECT id, song_id AS "songId", title, artist, youtube_id AS "youtubeId",
            requested_by AS "requestedBy", amount::float AS amount, priority,
            transaction_id AS "transactionId", queue_status AS "queueStatus", paid_at AS "paidAt"
     FROM orders
     WHERE room_slug = $1 AND status = 'PAID' AND queue_status IN ('PLAYING', 'WAITING')
     ORDER BY (queue_status = 'PLAYING') DESC, priority DESC, paid_at ASC`,
    [roomSlug]
  );

  const { rows: statRows } = await pool.query(
    `SELECT
       COALESCE(SUM(amount), 0)::float AS "totalRevenue",
       COALESCE(SUM(CASE WHEN paid_at >= (date_trunc('day', NOW() AT TIME ZONE 'America/Mexico_City') AT TIME ZONE 'America/Mexico_City') THEN amount ELSE 0 END), 0)::float AS "todayRevenue",
       COUNT(*)::int AS "totalSongsPaid",
       COUNT(CASE WHEN priority = TRUE THEN 1 END)::int AS "vipCount"
     FROM orders
     WHERE room_slug = $1 AND status = 'PAID'`,
    [roomSlug]
  );

  return { room, activeRows, stats: statRows[0] };
}

async function getRoomAdminStats(roomSlug) {
  if (!pool) return null;
  const { rows: kpiRows } = await pool.query(
    `SELECT
       COALESCE(SUM(CASE WHEN status = 'PAID' THEN amount ELSE 0 END), 0)::float AS "totalRevenue",
       COALESCE(SUM(CASE WHEN status = 'PAID' AND paid_at >= (date_trunc('day', NOW() AT TIME ZONE 'America/Mexico_City') AT TIME ZONE 'America/Mexico_City') THEN amount ELSE 0 END), 0)::float AS "todayRevenue",
       COUNT(CASE WHEN status = 'PAID' THEN 1 END)::int AS "totalSongsPaid",
       COUNT(CASE WHEN status = 'PAID' AND priority = TRUE THEN 1 END)::int AS "vipCount",
       COUNT(CASE WHEN status = 'PAID' AND priority = FALSE THEN 1 END)::int AS "normalCount",
       COUNT(CASE WHEN status = 'PAID' AND reconciled = TRUE THEN 1 END)::int AS "reconciledCount",
       COUNT(CASE WHEN status = 'PENDING' THEN 1 END)::int AS "pendingCount"
     FROM orders
     WHERE room_slug = $1`,
    [roomSlug]
  );

  const { rows: recentOrders } = await pool.query(
    `SELECT id, order_type AS "orderType", amount::float AS amount, num_ref AS "numRef",
            transaction_id AS "transactionId", title, artist, youtube_id AS "youtubeId",
            requested_by AS "requestedBy", priority, queue_status AS "queueStatus", paid_at AS "paidAt",
            invoice_folio AS "invoiceFolio", reconciled, reconciled_at AS "reconciledAt",
            rfc_receptor AS "rfcReceptor", razon_social AS "razonSocial"
     FROM orders
     WHERE room_slug = $1 AND status = 'PAID'
     ORDER BY paid_at DESC
     LIMIT 30`,
    [roomSlug]
  );

  const { rows: topSongs } = await pool.query(
    `SELECT title, artist, youtube_id AS "youtubeId",
            COUNT(*)::int AS plays,
            COALESCE(SUM(amount), 0)::float AS revenue
     FROM orders
     WHERE room_slug = $1 AND status = 'PAID'
     GROUP BY title, artist, youtube_id
     ORDER BY plays DESC, revenue DESC
     LIMIT 5`,
    [roomSlug]
  );

  return {
    kpis: kpiRows[0],
    recentOrders,
    topSongs
  };
}

async function updateOrderFiscalData(roomSlug, orderId, { rfcReceptor, razonSocial }) {
  if (!pool) return null;
  const { rows } = await pool.query(
    `UPDATE orders
     SET rfc_receptor = $3, razon_social = $4
     WHERE room_slug = $1 AND id = $2 AND status = 'PAID'
     RETURNING id, invoice_folio AS "invoiceFolio", rfc_receptor AS "rfcReceptor", razon_social AS "razonSocial", reconciled`,
    [roomSlug, orderId, rfcReceptor, razonSocial]
  );
  return rows[0] || null;
}

async function listReconciledInvoices(roomSlug) {
  if (!pool) return [];
  const { rows } = await pool.query(
    `SELECT invoice_folio AS "invoiceFolio", paid_at AS "paidAt", reconciled_at AS "reconciledAt",
            title, artist, order_type AS "orderType", priority, amount::float AS amount,
            num_ref AS "numRef", transaction_id AS "transactionId",
            rfc_receptor AS "rfcReceptor", razon_social AS "razonSocial", reconciled
     FROM orders
     WHERE room_slug = $1 AND status = 'PAID'
     ORDER BY paid_at DESC
     LIMIT 500`,
    [roomSlug]
  );
  return rows;
}

module.exports = {
  initDb,
  isDbEnabled,
  getRoom,
  listRooms,
  createRoom,
  updateRoomPricing,
  updateRoomTheme,
  insertPendingOrder,
  markOrderPaidDb,
  setQueueStatusDb,
  clearRoomQueueDb,
  loadRoomSnapshot,
  getRoomAdminStats,
  updateOrderFiscalData,
  listReconciledInvoices
};
