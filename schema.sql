-- Esquema PostgreSQL (Neon) para RokoPay Multi-Salas

CREATE TABLE IF NOT EXISTS rooms (
  slug TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  venue_type TEXT NOT NULL DEFAULT 'Cafetería / Bar',
  normal_price NUMERIC(10, 2) NOT NULL DEFAULT 0.01,
  vip_price NUMERIC(10, 2) NOT NULL DEFAULT 0.05,
  admin_pin TEXT NOT NULL DEFAULT '1234',
  user_pin TEXT NOT NULL DEFAULT '',
  theme JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE rooms ADD COLUMN IF NOT EXISTS user_pin TEXT NOT NULL DEFAULT '';
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS theme JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  room_slug TEXT NOT NULL REFERENCES rooms(slug) ON DELETE CASCADE,
  order_type TEXT NOT NULL DEFAULT 'qr',
  status TEXT NOT NULL DEFAULT 'PENDING',
  amount NUMERIC(10, 2) NOT NULL,
  concept TEXT NOT NULL,
  num_ref TEXT,
  transaction_id TEXT UNIQUE,
  song_id TEXT,
  title TEXT NOT NULL,
  artist TEXT NOT NULL,
  youtube_id TEXT NOT NULL,
  requested_by TEXT NOT NULL DEFAULT 'Anónimo',
  priority BOOLEAN NOT NULL DEFAULT FALSE,
  queue_status TEXT NOT NULL DEFAULT 'NONE',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  paid_at TIMESTAMPTZ,
  invoice_folio TEXT,
  reconciled BOOLEAN NOT NULL DEFAULT FALSE,
  reconciled_at TIMESTAMPTZ,
  rfc_receptor TEXT NOT NULL DEFAULT 'XAXX010101000',
  razon_social TEXT NOT NULL DEFAULT 'PÚBLICO EN GENERAL'
);

ALTER TABLE orders ADD COLUMN IF NOT EXISTS invoice_folio TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS reconciled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS reconciled_at TIMESTAMPTZ;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS rfc_receptor TEXT NOT NULL DEFAULT 'XAXX010101000';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS razon_social TEXT NOT NULL DEFAULT 'PÚBLICO EN GENERAL';

UPDATE orders
SET reconciled = TRUE,
    reconciled_at = COALESCE(paid_at, created_at),
    invoice_folio = 'RP-' || TO_CHAR(COALESCE(paid_at, created_at), 'YYYYMMDD') || '-' || UPPER(LEFT(MD5(id), 6))
WHERE status = 'PAID' AND invoice_folio IS NULL;

CREATE INDEX IF NOT EXISTS idx_orders_room_status ON orders (room_slug, status, paid_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_room_queue ON orders (room_slug, queue_status, priority DESC, paid_at ASC);

INSERT INTO rooms (slug, name, venue_type, normal_price, vip_price, admin_pin)
VALUES ('astralx', 'RokoPay · AstralX', 'Sala Principal', 0.01, 0.05, '1234')
ON CONFLICT (slug) DO NOTHING;
