-- Applied on every startup; every statement is idempotent.

CREATE TABLE IF NOT EXISTS settings (
  id int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  require_approval boolean NOT NULL DEFAULT false,
  base_amount int NOT NULL DEFAULT 50 CHECK (base_amount >= 0),
  early_bird_bonus int NOT NULL DEFAULT 0 CHECK (early_bird_bonus >= 0),
  early_bird_cutoff timestamptz,
  ordering_paused boolean NOT NULL DEFAULT false,
  open_order_limit int NOT NULL DEFAULT 1 CHECK (open_order_limit >= 1),
  last_sync_at timestamptz,
  last_sync_error text
);
INSERT INTO settings (id) VALUES (1) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS staff (
  id serial PRIMARY KEY,
  username text NOT NULL UNIQUE,
  name text NOT NULL,
  password_hash text NOT NULL,
  roles text[] NOT NULL CHECK (roles <@ ARRAY['admin','desk','kitchen','game_manager']),
  active boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS import_batches (
  id serial PRIMARY KEY,
  file_name text NOT NULL,
  created_by int NOT NULL REFERENCES staff(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  confirmed_at timestamptz,
  rows jsonb NOT NULL,
  counts jsonb
);

CREATE TABLE IF NOT EXISTS attendees (
  id serial PRIMARY KEY,
  response_id text UNIQUE,
  full_name text NOT NULL,
  mobile_key text NOT NULL,
  registered_at timestamptz,
  source text NOT NULL CHECK (source IN ('sparsh','import','manual')),
  approved boolean NOT NULL DEFAULT false,
  approved_source text,
  approved_by int REFERENCES staff(id),
  checked_in_at timestamptz,
  checked_in_by int REFERENCES staff(id),
  login_hash text UNIQUE,
  active boolean NOT NULL DEFAULT true,
  balance int NOT NULL DEFAULT 0 CHECK (balance >= 0)
);
CREATE INDEX IF NOT EXISTS attendees_mobile ON attendees (mobile_key);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,
  attendee_id int REFERENCES attendees(id),
  staff_id int REFERENCES staff(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((attendee_id IS NULL) <> (staff_id IS NULL))
);

CREATE TABLE IF NOT EXISTS menu_items (
  id serial PRIMARY KEY,
  name text NOT NULL,
  category text NOT NULL DEFAULT 'Food',
  tags text[] NOT NULL DEFAULT '{}',
  price int NOT NULL CHECK (price > 0),
  stock int CHECK (stock >= 0),          -- null = unlimited
  sold_out boolean NOT NULL DEFAULT false, -- manual toggle; stock = 0 also sells out
  active boolean NOT NULL DEFAULT true,
  sort int NOT NULL DEFAULT 0
);

CREATE SEQUENCE IF NOT EXISTS order_number;
CREATE TABLE IF NOT EXISTS orders (
  id serial PRIMARY KEY,
  number int NOT NULL DEFAULT nextval('order_number') UNIQUE,
  attendee_id int NOT NULL REFERENCES attendees(id),
  status text NOT NULL DEFAULT 'received'
    CHECK (status IN ('received','preparing','ready','picked_up','cancelled','rejected')),
  total int NOT NULL CHECK (total > 0),
  reject_reason text,
  idempotency_key text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS orders_open ON orders (status) WHERE status IN ('received','preparing','ready');

CREATE TABLE IF NOT EXISTS order_items (
  order_id int NOT NULL REFERENCES orders(id),
  item_id int NOT NULL REFERENCES menu_items(id),
  name text NOT NULL,
  qty int NOT NULL CHECK (qty > 0),
  price int NOT NULL,
  PRIMARY KEY (order_id, item_id)
);

CREATE TABLE IF NOT EXISTS ledger (
  id bigserial PRIMARY KEY,
  attendee_id int NOT NULL REFERENCES attendees(id),
  type text NOT NULL CHECK (type IN
    ('ticket_grant','early_bird_bonus','game_entry','game_award','food_order','refund','adjustment')),
  amount int NOT NULL CHECK (amount <> 0),
  reason text,
  order_id int REFERENCES orders(id),
  created_by int REFERENCES staff(id),
  idempotency_key text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ledger_one_grant ON ledger (attendee_id, type)
  WHERE type IN ('ticket_grant','early_bird_bonus');
CREATE INDEX IF NOT EXISTS ledger_attendee ON ledger (attendee_id, id DESC);

-- ---------- games (build order item 4) ----------

ALTER TABLE settings ADD COLUMN IF NOT EXISTS player_secret text;  -- signs player QR codes; shared by every task
ALTER TABLE attendees ADD COLUMN IF NOT EXISTS player_code text UNIQUE; -- 5-character typed fallback

CREATE TABLE IF NOT EXISTS games (
  id serial PRIMARY KEY,
  name text NOT NULL,
  location text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  entry_cost int NOT NULL DEFAULT 0 CHECK (entry_cost >= 0),
  prizes int[] NOT NULL CHECK (cardinality(prizes) BETWEEN 1 AND 10 AND 0 <= ALL (prizes)), -- 1 value = fixed prize, more = by placing
  player_cap int CHECK (player_cap >= 0),   -- null = no cap
  budget int CHECK (budget >= 0),           -- null = no budget
  awarded int NOT NULL DEFAULT 0 CHECK (awarded >= 0 AND (budget IS NULL OR awarded <= budget)),
  open boolean NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS game_managers (
  game_id int NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  staff_id int NOT NULL REFERENCES staff(id),
  PRIMARY KEY (game_id, staff_id)
);

CREATE TABLE IF NOT EXISTS plays (
  id serial PRIMARY KEY,
  game_id int NOT NULL REFERENCES games(id),
  attendee_id int NOT NULL REFERENCES attendees(id),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','won','lost','undone')),
  entry_cost int NOT NULL,
  place int,                -- 1st, 2nd… when prizes go by placing ("placing" is reserved in SQL)
  prize int NOT NULL DEFAULT 0 CHECK (prize >= 0),
  started_by int NOT NULL REFERENCES staff(id),
  closed_by int REFERENCES staff(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  idempotency_key text NOT NULL UNIQUE
);
-- At most one open play per player per game: a second scan shows it and charges nothing.
CREATE UNIQUE INDEX IF NOT EXISTS plays_one_open ON plays (game_id, attendee_id) WHERE status = 'open';

ALTER TABLE ledger ADD COLUMN IF NOT EXISTS play_id int REFERENCES plays(id);

-- ---------- broadcasts (build order item 6) ----------

CREATE TABLE IF NOT EXISTS broadcasts (
  id serial PRIMARY KEY,
  audience text NOT NULL CHECK (audience IN ('attendees','staff')),
  role text CHECK (role IN ('desk','kitchen','game_manager')),  -- null = all staff
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal','urgent')),
  body text NOT NULL CHECK (length(body) BETWEEN 1 AND 280),
  created_by int NOT NULL REFERENCES staff(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  retracted_at timestamptz,
  retracted_by int REFERENCES staff(id),
  CHECK (audience = 'staff' OR role IS NULL)
);

CREATE TABLE IF NOT EXISTS broadcast_acks (
  broadcast_id int NOT NULL REFERENCES broadcasts(id),
  staff_id int NOT NULL REFERENCES staff(id),
  at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (broadcast_id, staff_id)
);

-- ---------- event guide and map (build order item 7) ----------

CREATE TABLE IF NOT EXISTS places (
  id serial PRIMARY KEY,
  name text NOT NULL,
  type text NOT NULL CHECK (type IN ('food','desk','stage','restrooms','first_aid','other')), -- games come from the games table
  description text NOT NULL DEFAULT '',
  location text NOT NULL DEFAULT '',  -- matches a marker drawn on the map image, e.g. "B4"
  hours text NOT NULL DEFAULT '',
  open boolean NOT NULL DEFAULT true
);

ALTER TABLE settings ADD COLUMN IF NOT EXISTS map_image bytea;  -- in Postgres: no S3 bucket, and backups cover it
ALTER TABLE settings ADD COLUMN IF NOT EXISTS map_type text;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS map_version int NOT NULL DEFAULT 0;
