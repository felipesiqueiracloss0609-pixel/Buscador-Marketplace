import { DatabaseSync } from 'node:sqlite';
import { ensureDataDirectories, paths, readSettings } from './config.mjs';

ensureDataDirectories();
export const db = new DatabaseSync(paths.database);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS scan_runs (
    id TEXT PRIMARY KEY,
    started_at TEXT NOT NULL,
    finished_at TEXT,
    status TEXT NOT NULL,
    searches INTEGER NOT NULL DEFAULT 0,
    screens INTEGER NOT NULL DEFAULT 0,
    listings_found INTEGER NOT NULL DEFAULT 0,
    message TEXT
  );

  CREATE TABLE IF NOT EXISTS listings (
    id TEXT PRIMARY KEY,
    marketplace_id TEXT,
    url TEXT NOT NULL,
    title TEXT NOT NULL,
    normalized_title TEXT NOT NULL,
    category TEXT,
    price_cents INTEGER,
    resale_low_cents INTEGER,
    resale_high_cents INTEGER,
    reference_ask_cents INTEGER,
    comparable_count INTEGER NOT NULL DEFAULT 0,
    purchase_cost_cents INTEGER,
    sold_price_cents INTEGER,
    condition_label TEXT,
    location TEXT,
    confidence REAL NOT NULL DEFAULT 0,
    ai_note TEXT,
    status TEXT NOT NULL DEFAULT 'new',
    screenshot_path TEXT,
    first_seen_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE UNIQUE INDEX IF NOT EXISTS listings_marketplace_id_idx
    ON listings(marketplace_id) WHERE marketplace_id IS NOT NULL;

  CREATE TABLE IF NOT EXISTS observations (
    id TEXT PRIMARY KEY,
    listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
    scan_id TEXT REFERENCES scan_runs(id) ON DELETE SET NULL,
    price_cents INTEGER,
    title TEXT,
    location TEXT,
    observed_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS outcomes (
    id TEXT PRIMARY KEY,
    listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
    outcome TEXT NOT NULL,
    purchase_cost_cents INTEGER,
    sold_price_cents INTEGER,
    note TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS alerts (
    listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
    alert_type TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (listing_id, alert_type)
  );

  CREATE INDEX IF NOT EXISTS observations_listing_time_idx
    ON observations(listing_id, observed_at DESC);
  CREATE INDEX IF NOT EXISTS listings_status_updated_idx
    ON listings(status, updated_at DESC);
`);

const listingColumns = new Set(db.prepare('PRAGMA table_info(listings)').all().map((column) => column.name));
if (!listingColumns.has('reference_ask_cents')) db.exec('ALTER TABLE listings ADD COLUMN reference_ask_cents INTEGER');
if (!listingColumns.has('comparable_count')) db.exec('ALTER TABLE listings ADD COLUMN comparable_count INTEGER NOT NULL DEFAULT 0');

function mapListing(row) {
  if (!row) return null;
  return {
    ...row,
    observations: Number(row.observations ?? 0),
    priceHistory: row.price_history ? JSON.parse(row.price_history) : [],
  };
}

export function listListings({ status = 'active', limit = 100 } = {}) {
  const statusClause = status === 'all' ? '' : status === 'active'
    ? "WHERE l.status IN ('new','watching','offer_made','bought','repairing')"
    : 'WHERE l.status = ?';
  const params = status === 'all' || status === 'active' ? [limit] : [status, limit];
  const rows = db.prepare(`
    SELECT l.*,
      (SELECT COUNT(*) FROM observations o WHERE o.listing_id = l.id) AS observations,
      (SELECT COUNT(*) FROM listings sold WHERE sold.normalized_title=l.normalized_title AND sold.status='sold') AS known_sales,
      (SELECT json_group_array(json_object('priceCents', p.price_cents, 'observedAt', p.observed_at))
        FROM (SELECT price_cents, observed_at FROM observations WHERE listing_id = l.id
              ORDER BY observed_at DESC LIMIT 12) p) AS price_history
    FROM listings l ${statusClause}
    ORDER BY l.updated_at DESC LIMIT ?
  `).all(...params);
  const settings = readSettings();
  const minProfitCents = settings.minProfitCents;
  return rows.map((row) => {
    const item = mapListing(row);
    item.maxOfferCents = item.reference_ask_cents === null ? null : Math.max(0, item.reference_ask_cents - minProfitCents);
    if (item.maxOfferCents !== null && settings.maxPurchaseCents !== null) item.maxOfferCents = Math.min(item.maxOfferCents, settings.maxPurchaseCents);
    item.potentialProfitCents = item.reference_ask_cents === null || item.price_cents === null
      ? null : item.reference_ask_cents - item.price_cents;
    item.potentialDeal = item.maxOfferCents !== null && item.price_cents !== null && item.price_cents <= item.maxOfferCents;
    return item;
  });
}

export function getSummary() {
  const counts = db.prepare(`
    SELECT
      COUNT(*) FILTER (WHERE status IN ('new','watching','offer_made')) AS opportunities,
      COUNT(*) FILTER (WHERE status IN ('bought','repairing')) AS in_progress,
      COUNT(*) FILTER (WHERE status = 'sold') AS sold,
      COALESCE(SUM(CASE WHEN status = 'sold' AND sold_price_cents IS NOT NULL AND purchase_cost_cents IS NOT NULL
        THEN sold_price_cents - purchase_cost_cents ELSE 0 END), 0) AS realized_margin_cents
    FROM listings
  `).get();
  const latestScan = db.prepare('SELECT * FROM scan_runs ORDER BY started_at DESC LIMIT 1').get();
  return { ...counts, latestScan: latestScan ?? null };
}

export function createScan(id, startedAt, searches) {
  db.prepare(`INSERT INTO scan_runs (id, started_at, status, searches) VALUES (?, ?, 'running', ?)`)
    .run(id, startedAt, searches);
}

export function finishScan(id, { status, finishedAt, screens, listingsFound, message }) {
  db.prepare(`UPDATE scan_runs SET status=?, finished_at=?, screens=?, listings_found=?, message=? WHERE id=?`)
    .run(status, finishedAt, screens, listingsFound, message ?? null, id);
}

export function listScans(limit = 20) {
  return db.prepare('SELECT * FROM scan_runs ORDER BY started_at DESC LIMIT ?').all(limit);
}

export function upsertListing(listing, scanId) {
  const now = new Date().toISOString();
  const existing = listing.marketplaceId
    ? db.prepare('SELECT id FROM listings WHERE marketplace_id=?').get(listing.marketplaceId)
    : db.prepare('SELECT id FROM listings WHERE url=?').get(listing.url);
  const id = existing?.id ?? listing.id;
  if (existing) {
    db.prepare(`UPDATE listings SET title=?, normalized_title=?, category=?, price_cents=?, condition_label=?,
      location=?, confidence=?, ai_note=?, screenshot_path=COALESCE(?, screenshot_path), last_seen_at=?, updated_at=?
      WHERE id=?`).run(listing.title, listing.normalizedTitle, listing.category ?? null, listing.priceCents,
      listing.condition ?? null, listing.location ?? null, listing.confidence ?? 0, listing.note ?? null,
      listing.screenshotPath ?? null, now, now, id);
  } else {
    db.prepare(`INSERT INTO listings (id, marketplace_id, url, title, normalized_title, category, price_cents,
      condition_label, location, confidence, ai_note, screenshot_path, first_seen_at, last_seen_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, listing.marketplaceId ?? null, listing.url, listing.title, listing.normalizedTitle,
        listing.category ?? null, listing.priceCents ?? null, listing.condition ?? null, listing.location ?? null,
        listing.confidence ?? 0, listing.note ?? null, listing.screenshotPath ?? null, now, now, now, now);
  }
  db.prepare('INSERT INTO observations (id, listing_id, scan_id, price_cents, title, location, observed_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(crypto.randomUUID(), id, scanId, listing.priceCents ?? null, listing.title, listing.location ?? null, now);
  return id;
}

export function refreshMarketReference(id) {
  const item = db.prepare('SELECT normalized_title FROM listings WHERE id=?').get(id);
  if (!item?.normalized_title) return;
  const group = db.prepare(`
    SELECT l.id,
      (SELECT o.price_cents FROM observations o WHERE o.listing_id=l.id AND o.price_cents IS NOT NULL
       ORDER BY o.observed_at DESC LIMIT 1) AS latest_price
    FROM listings l
    WHERE l.normalized_title=? AND l.status NOT IN ('sold','discarded')
      AND EXISTS (SELECT 1 FROM observations o WHERE o.listing_id=l.id AND o.price_cents IS NOT NULL
        AND o.observed_at >= datetime('now','-60 days'))
  `).all(item.normalized_title).filter((row) => Number.isInteger(row.latest_price));
  const update = db.prepare('UPDATE listings SET reference_ask_cents=?, comparable_count=? WHERE id=?');
  for (const target of group) {
    const peers = group.filter((candidate) => candidate.id !== target.id).map((candidate) => candidate.latest_price).sort((a, b) => a - b);
    if (peers.length < 3) {
      update.run(null, peers.length, target.id);
      continue;
    }
    const middle = Math.floor(peers.length / 2);
    const median = peers.length % 2 ? peers[middle] : Math.round((peers[middle - 1] + peers[middle]) / 2);
    update.run(median, peers.length, target.id);
  }
}

export function claimPotentialDealAlert(id, minProfitCents, maxPurchaseCents = null) {
  const item = db.prepare('SELECT reference_ask_cents, price_cents FROM listings WHERE id=?').get(id);
  if (item?.reference_ask_cents === null || item?.reference_ask_cents === undefined || item.price_cents === null) return false;
  const maxOffer = Math.max(0, item.reference_ask_cents - minProfitCents);
  const configuredMaximum = maxPurchaseCents === null ? maxOffer : Math.min(maxOffer, maxPurchaseCents);
  if (item.price_cents > configuredMaximum) return false;
  const result = db.prepare(`INSERT OR IGNORE INTO alerts (listing_id, alert_type, created_at)
    VALUES (?, 'potential_deal', ?)`)
    .run(id, new Date().toISOString());
  return result.changes > 0;
}

const statusValues = new Set(['new', 'watching', 'offer_made', 'bought', 'repairing', 'sold', 'discarded']);
export function updateListingStatus(id, { status, purchaseCostCents, soldPriceCents, note }) {
  if (!statusValues.has(status)) throw new Error('Status de item inválido.');
  const now = new Date().toISOString();
  db.prepare(`UPDATE listings SET status=?, purchase_cost_cents=COALESCE(?, purchase_cost_cents),
    sold_price_cents=COALESCE(?, sold_price_cents), updated_at=? WHERE id=?`)
    .run(status, purchaseCostCents ?? null, soldPriceCents ?? null, now, id);
  db.prepare(`INSERT INTO outcomes (id, listing_id, outcome, purchase_cost_cents, sold_price_cents, note, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(crypto.randomUUID(), id, status, purchaseCostCents ?? null, soldPriceCents ?? null, note ?? null, now);
}

export function getListing(id) {
  return listListings({ status: 'all', limit: 1000 }).find((item) => item.id === id) ?? null;
}

export function exportLocalBackup() {
  const tableNames = ['scan_runs', 'listings', 'observations', 'outcomes', 'alerts'];
  const tables = Object.fromEntries(tableNames.map((name) => [name, db.prepare(`SELECT * FROM ${name}`).all()]));
  tables.listings = tables.listings.map(({ screenshot_path, ...listing }) => listing);
  return {
    format: 'buscador-marketplace-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: readSettings(),
    tables,
  };
}

