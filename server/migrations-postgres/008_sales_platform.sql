-- Sales platform: portfolio, pricing (services, packages, payment options), promotions and promo codes,
-- scheduled price changes + price history, orders (items, status history, messages, attachments, payment
-- schedule), page-view counters and an audit log. Admin roles.
-- Additive only: new tables plus one new column on admins (existing rows become 'owner', i.e. unchanged access).
-- Nothing existing is modified or deleted. Safe to apply on a live database.
-- Translatable text lives in `i18n` JSONB documents {"hy": {...}, "en": {...}} validated by shared/sales.js.
-- Amounts are whole Armenian drams (BIGINT).

ALTER TABLE admins ADD COLUMN role TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner', 'manager', 'editor', 'sales'));

-- ---------- portfolio ----------------------------------------------------------------------------------------
CREATE TABLE portfolio_categories (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  slug       TEXT NOT NULL CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  i18n       JSONB NOT NULL DEFAULT '{}'::jsonb,
  position   INTEGER NOT NULL DEFAULT 0,
  active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT portfolio_categories_slug_key UNIQUE (slug)
);

CREATE TABLE portfolio_projects (
  id             INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  slug           TEXT NOT NULL CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(slug) <= 80),
  category_id    INTEGER REFERENCES portfolio_categories(id) ON DELETE SET NULL,
  status         TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  featured       BOOLEAN NOT NULL DEFAULT FALSE,
  show_on_home   BOOLEAN NOT NULL DEFAULT FALSE,
  position       INTEGER NOT NULL DEFAULT 0,
  i18n           JSONB NOT NULL DEFAULT '{}'::jsonb,   -- name, client, short, description, services[], seoTitle, seoDescription
  technologies   TEXT[] NOT NULL DEFAULT '{}',
  live_url       TEXT NOT NULL DEFAULT '',
  app_store_url  TEXT NOT NULL DEFAULT '',
  play_store_url TEXT NOT NULL DEFAULT '',
  completed_on   DATE,
  project_state  TEXT NOT NULL DEFAULT '' CHECK (project_state IN ('', 'completed', 'in_progress', 'maintained')),
  cover_media_id INTEGER,                              -- FK added below (portfolio_media references this table)
  views          INTEGER NOT NULL DEFAULT 0,
  search_text    TEXT NOT NULL DEFAULT '',
  source         TEXT NOT NULL DEFAULT 'admin',        -- 'import:portfolio-pdf' for rows created by migration 009
  published_at   TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by     TEXT,
  CONSTRAINT portfolio_projects_slug_key UNIQUE (slug)
);
CREATE INDEX idx_portfolio_projects_list ON portfolio_projects (status, position, id);

CREATE TABLE portfolio_media (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project_id  INTEGER NOT NULL REFERENCES portfolio_projects(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('image', 'video')),
  role        TEXT NOT NULL DEFAULT 'gallery' CHECK (role IN ('gallery', 'desktop', 'mobile')),
  url         TEXT NOT NULL CHECK (url ~ '^/(assets/portfolio|media/portfolio)/[A-Za-z0-9._/-]+$'),
  thumb_url   TEXT CHECK (thumb_url IS NULL OR thumb_url ~ '^/(assets/portfolio|media/portfolio)/[A-Za-z0-9._/-]+$'),
  file_name   TEXT,                                    -- set for uploaded files (CMS_UPLOAD_DIR); NULL for files shipped in public/
  mime        TEXT NOT NULL,
  size_bytes  INTEGER NOT NULL DEFAULT 0,
  width       INTEGER,
  height      INTEGER,
  alt         JSONB NOT NULL DEFAULT '{}'::jsonb,
  position    INTEGER NOT NULL DEFAULT 0,
  visible     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_portfolio_media_project ON portfolio_media (project_id, position, id);
ALTER TABLE portfolio_projects ADD CONSTRAINT portfolio_projects_cover_fk FOREIGN KEY (cover_media_id) REFERENCES portfolio_media(id) ON DELETE SET NULL;

-- ---------- pricing ------------------------------------------------------------------------------------------
CREATE TABLE service_categories (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  slug       TEXT NOT NULL CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  i18n       JSONB NOT NULL DEFAULT '{}'::jsonb,       -- name, description
  position   INTEGER NOT NULL DEFAULT 0,
  active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT service_categories_slug_key UNIQUE (slug)
);

CREATE TABLE services (
  id             INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  slug           TEXT NOT NULL CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(slug) <= 80),
  category_id    INTEGER NOT NULL REFERENCES service_categories(id),
  kind           TEXT NOT NULL DEFAULT 'service' CHECK (kind IN ('service', 'package')),
  status         TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  price_mode     TEXT NOT NULL DEFAULT 'fixed' CHECK (price_mode IN ('fixed', 'from', 'contract', 'hidden', 'quote')),
  position       INTEGER NOT NULL DEFAULT 0,
  featured       BOOLEAN NOT NULL DEFAULT FALSE,     -- featured package (home page, top of the pricing page)
  popular        BOOLEAN NOT NULL DEFAULT FALSE,     -- "popular / recommended" badge
  show_on_home   BOOLEAN NOT NULL DEFAULT FALSE,
  is_addon       BOOLEAN NOT NULL DEFAULT FALSE,     -- offered as an additional service in the order form
  in_comparison  BOOLEAN NOT NULL DEFAULT FALSE,     -- appears as a column of the comparison table
  allow_quote    BOOLEAN NOT NULL DEFAULT TRUE,      -- "custom quotation" request is available
  i18n           JSONB NOT NULL DEFAULT '{}'::jsonb, -- name, short, description, features[], free[], maintenance, devDuration, contractNote, badge, promoBadge, seo*
  compare        JSONB NOT NULL DEFAULT '{}'::jsonb, -- comparison feature key -> true/false or {"hy","en"} text
  addon_ids      INTEGER[] NOT NULL DEFAULT '{}',    -- empty = every published add-on is offered
  source         TEXT NOT NULL DEFAULT 'admin',
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by     TEXT,
  CONSTRAINT services_slug_key UNIQUE (slug)
);
CREATE INDEX idx_services_list ON services (status, category_id, position, id);

CREATE TABLE payment_options (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  service_id  INTEGER NOT NULL REFERENCES services(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('one_time', 'installment', 'subscription', 'dev_maintenance', 'quote')),
  months      INTEGER CHECK (months IS NULL OR months BETWEEN 1 AND 120),
  price       BIGINT CHECK (price IS NULL OR price >= 0),         -- one-time price / development fee
  initial     BIGINT CHECK (initial IS NULL OR initial >= 0),     -- initial payment
  monthly     BIGINT CHECK (monthly IS NULL OR monthly >= 0),     -- monthly payment
  maintenance BIGINT CHECK (maintenance IS NULL OR maintenance >= 0), -- monthly maintenance fee
  is_from     BOOLEAN NOT NULL DEFAULT FALSE,                     -- amounts are "from" (starting at)
  is_default  BOOLEAN NOT NULL DEFAULT FALSE,
  active      BOOLEAN NOT NULL DEFAULT TRUE,
  position    INTEGER NOT NULL DEFAULT 0,
  i18n        JSONB NOT NULL DEFAULT '{}'::jsonb,                 -- label, note (ownership and service conditions)
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_payment_options_service ON payment_options (service_id, position, id);

CREATE TABLE comparison_features (
  id       INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  key      TEXT NOT NULL CHECK (key ~ '^[a-z0-9_-]{1,40}$'),
  i18n     JSONB NOT NULL DEFAULT '{}'::jsonb,                    -- label
  position INTEGER NOT NULL DEFAULT 0,
  active   BOOLEAN NOT NULL DEFAULT TRUE,                         -- shown in the comparison table
  CONSTRAINT comparison_features_key_key UNIQUE (key)
);

-- Page-wide pricing texts and conditions (single row): hero, advantages, notes, order terms, privacy notice.
CREATE TABLE pricing_settings (
  id         BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
  i18n       JSONB NOT NULL DEFAULT '{}'::jsonb,
  config     JSONB NOT NULL DEFAULT '{}'::jsonb,           -- comparison rows shown, etc.
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by TEXT
);

CREATE TABLE price_schedules (
  id           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  option_id    INTEGER NOT NULL REFERENCES payment_options(id) ON DELETE CASCADE,
  effective_at TIMESTAMPTZ NOT NULL,
  changes      JSONB NOT NULL,                                     -- subset of {price, initial, monthly, maintenance, months}
  status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'applied', 'cancelled')),
  note         TEXT NOT NULL DEFAULT '',
  created_by   TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  applied_at   TIMESTAMPTZ
);
CREATE INDEX idx_price_schedules_due ON price_schedules (status, effective_at);

CREATE TABLE price_history (
  id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  service_id INTEGER NOT NULL REFERENCES services(id) ON DELETE CASCADE,
  option_id  INTEGER,                                              -- kept even after the option is deleted
  field      TEXT NOT NULL,
  old_value  BIGINT,
  new_value  BIGINT,
  source     TEXT NOT NULL CHECK (source IN ('manual', 'schedule', 'import', 'delete')),
  admin_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_price_history_service ON price_history (service_id, created_at);

-- ---------- promotions -----------------------------------------------------------------------------------------
CREATE TABLE promotions (
  id                 INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  i18n               JSONB NOT NULL DEFAULT '{}'::jsonb,           -- name, description, badge
  type               TEXT NOT NULL CHECK (type IN ('percent', 'fixed')),
  value              BIGINT NOT NULL CHECK (value > 0),
  scope              TEXT NOT NULL CHECK (scope IN ('site', 'category', 'service')),
  category_ids       INTEGER[] NOT NULL DEFAULT '{}',
  service_ids        INTEGER[] NOT NULL DEFAULT '{}',
  option_kinds       TEXT[] NOT NULL DEFAULT '{}',                 -- empty = every payment model
  starts_at          TIMESTAMPTZ,
  ends_at            TIMESTAMPTZ,
  show_countdown     BOOLEAN NOT NULL DEFAULT FALSE,
  active             BOOLEAN NOT NULL DEFAULT FALSE,
  christmas          BOOLEAN NOT NULL DEFAULT FALSE,
  christmas_behavior TEXT NOT NULL DEFAULT 'require_mode' CHECK (christmas_behavior IN ('require_mode', 'independent')),
  priority           INTEGER NOT NULL DEFAULT 0,
  code_required      BOOLEAN NOT NULL DEFAULT FALSE,
  max_uses           INTEGER CHECK (max_uses IS NULL OR max_uses > 0),
  uses               INTEGER NOT NULL DEFAULT 0,
  show_on_home       BOOLEAN NOT NULL DEFAULT FALSE,
  deactivated_reason TEXT,                                         -- 'expired' when the sweeper switched it off
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by         TEXT,
  CONSTRAINT promotions_percent_range CHECK (type <> 'percent' OR value BETWEEN 1 AND 90),
  CONSTRAINT promotions_dates CHECK (starts_at IS NULL OR ends_at IS NULL OR ends_at > starts_at),
  CONSTRAINT promotions_countdown_needs_end CHECK (NOT show_countdown OR ends_at IS NOT NULL)
);

CREATE TABLE promo_codes (
  id           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  promotion_id INTEGER NOT NULL REFERENCES promotions(id) ON DELETE CASCADE,
  code         TEXT NOT NULL CHECK (code ~ '^[A-Z0-9][A-Z0-9_-]{2,39}$'),
  max_uses     INTEGER CHECK (max_uses IS NULL OR max_uses > 0),
  uses         INTEGER NOT NULL DEFAULT 0,
  active       BOOLEAN NOT NULL DEFAULT TRUE,
  expires_at   TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT promo_codes_code_key UNIQUE (code)
);

-- ---------- orders ---------------------------------------------------------------------------------------------
CREATE TABLE orders (
  id                 INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_no           TEXT NOT NULL CHECK (order_no ~ '^MG-[2-9A-HJKMNP-Z]{6}$'),
  status             TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'accepted', 'discussion', 'offer_sent', 'confirmed', 'in_development', 'completed', 'cancelled')),
  lang               TEXT NOT NULL DEFAULT 'hy' CHECK (lang IN ('hy', 'en')),
  -- customer
  first_name         TEXT NOT NULL CHECK (char_length(first_name) BETWEEN 1 AND 60),
  last_name          TEXT NOT NULL CHECK (char_length(last_name) BETWEEN 1 AND 60),
  phone              TEXT NOT NULL CHECK (char_length(phone) BETWEEN 7 AND 20),
  email              TEXT NOT NULL CHECK (char_length(email) BETWEEN 3 AND 254),
  contact_method     TEXT NOT NULL DEFAULT 'phone',
  -- project
  business_name      TEXT NOT NULL DEFAULT '' CHECK (char_length(business_name) <= 120),
  business_activity  TEXT NOT NULL DEFAULT '' CHECK (char_length(business_activity) <= 200),
  description        TEXT NOT NULL DEFAULT '' CHECK (char_length(description) <= 4000),
  existing_website   TEXT NOT NULL DEFAULT '' CHECK (char_length(existing_website) <= 300),
  preferred_date     DATE,
  requirements       TEXT NOT NULL DEFAULT '' CHECK (char_length(requirements) <= 3000),
  -- price snapshot at submission (computed by the server; never changed afterwards)
  snapshot           JSONB NOT NULL,
  promo_code         TEXT,
  est_original       BIGINT,             -- estimated total before discounts (one-time + contract totals)
  est_discount       BIGINT NOT NULL DEFAULT 0,
  est_total          BIGINT,             -- estimated total after discounts
  est_monthly        BIGINT,             -- sum of monthly amounts (installments, subscriptions, maintenance)
  est_initial        BIGINT,
  quote_requested    BOOLEAN NOT NULL DEFAULT FALSE,
  -- agreement (set by an administrator; every change is in order_events)
  agreed_total       BIGINT CHECK (agreed_total IS NULL OR agreed_total >= 0),
  agreed_initial     BIGINT CHECK (agreed_initial IS NULL OR agreed_initial >= 0),
  agreed_monthly     BIGINT CHECK (agreed_monthly IS NULL OR agreed_monthly >= 0),
  agreed_months      INTEGER CHECK (agreed_months IS NULL OR agreed_months BETWEEN 1 AND 120),
  agreed_discount    BIGINT CHECK (agreed_discount IS NULL OR agreed_discount >= 0),
  quote_text         TEXT NOT NULL DEFAULT '' CHECK (char_length(quote_text) <= 4000),
  progress           INTEGER CHECK (progress IS NULL OR progress BETWEEN 0 AND 100),
  assignee_id        INTEGER REFERENCES admins(id) ON DELETE SET NULL,
  archived           BOOLEAN NOT NULL DEFAULT FALSE,
  -- security / duplicates
  idempotency_hash   TEXT,
  dedupe_hash        TEXT NOT NULL,
  token_version      INTEGER NOT NULL DEFAULT 1,           -- bump to revoke every tracking link
  terms_accepted_at  TIMESTAMPTZ NOT NULL,
  search_text        TEXT NOT NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT orders_order_no_key UNIQUE (order_no),
  CONSTRAINT orders_idempotency_key UNIQUE (idempotency_hash)
);
CREATE INDEX idx_orders_created ON orders (created_at);
CREATE INDEX idx_orders_status ON orders (status, archived);
CREATE INDEX idx_orders_dedupe ON orders (dedupe_hash, created_at);

CREATE TABLE order_items (
  id           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id     INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  role         TEXT NOT NULL CHECK (role IN ('main', 'addon')),
  service_id   INTEGER REFERENCES services(id) ON DELETE SET NULL,  -- the snapshot below keeps the name and amounts
  option_id    INTEGER,
  service_kind TEXT NOT NULL,
  name         TEXT NOT NULL,
  category     TEXT NOT NULL DEFAULT '',
  option_kind  TEXT NOT NULL,
  months       INTEGER,
  original     JSONB NOT NULL,                                       -- amounts before discount
  final        JSONB NOT NULL,                                       -- amounts after discount
  saving       BIGINT NOT NULL DEFAULT 0,
  promotion_id INTEGER,
  promotion    JSONB,                                                -- name/type/value at submission
  position     INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_order_items_order ON order_items (order_id);
CREATE INDEX idx_order_items_service ON order_items (service_id);

-- status changes, internal notes, customer-visible updates, price/assignment changes (the order's history)
CREATE TABLE order_events (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id    INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  type        TEXT NOT NULL CHECK (type IN ('created', 'status', 'note', 'message', 'agreement', 'assign', 'schedule', 'payment', 'archive', 'attachment', 'progress')),
  from_status TEXT,
  to_status   TEXT,
  body        TEXT NOT NULL DEFAULT '' CHECK (char_length(body) <= 4000),
  details     JSONB NOT NULL DEFAULT '{}'::jsonb,
  visible     BOOLEAN NOT NULL DEFAULT FALSE,                        -- shown to the customer on the tracking page
  admin_id    INTEGER REFERENCES admins(id) ON DELETE SET NULL,
  admin_name  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_order_events_order ON order_events (order_id, id);

CREATE TABLE order_attachments (
  id            INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id      INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  file_name     TEXT NOT NULL CHECK (file_name ~ '^[a-z0-9]{24}\.(pdf|jpg|png|webp|zip|docx|xlsx|pptx)$'),
  original_name TEXT NOT NULL DEFAULT '' CHECK (char_length(original_name) <= 200),
  mime          TEXT NOT NULL,
  size_bytes    INTEGER NOT NULL CHECK (size_bytes > 0),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT order_attachments_file_key UNIQUE (file_name)
);

CREATE TABLE order_payments (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id    INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  due_on      DATE NOT NULL,
  amount      BIGINT NOT NULL CHECK (amount >= 0),
  label       TEXT NOT NULL DEFAULT '' CHECK (char_length(label) <= 120),
  paid_at     TIMESTAMPTZ,                                           -- actual received payment (recorded by an admin)
  paid_amount BIGINT CHECK (paid_amount IS NULL OR paid_amount >= 0),
  position    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_order_payments_order ON order_payments (order_id, position);

-- ---------- analytics + audit ----------------------------------------------------------------------------------
CREATE TABLE page_views (
  day   DATE NOT NULL,
  page  TEXT NOT NULL CHECK (page IN ('home', 'portfolio', 'project', 'pricing', 'order', 'order_submitted')),
  key   TEXT NOT NULL DEFAULT '',
  views INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, page, key)
);

CREATE TABLE sales_audit_log (
  id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  admin_id   INTEGER REFERENCES admins(id) ON DELETE SET NULL,
  admin_name TEXT,
  entity     TEXT NOT NULL,
  entity_id  INTEGER,
  action     TEXT NOT NULL,
  details    JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_sales_audit_created ON sales_audit_log (created_at);
CREATE INDEX idx_sales_audit_entity ON sales_audit_log (entity, entity_id);
