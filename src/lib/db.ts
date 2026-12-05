import { DatabaseSync } from "node:sqlite";
import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";

// Single-file SQLite database + an images folder, both under DATA_DIR
// (a bind mount on the host in production, ./data in local dev).

export const DATA_DIR = path.resolve(process.env.DATA_DIR ?? "./data");
export const IMAGES_DIR = path.join(DATA_DIR, "images");
export const IMAGE_FILE_RE = /^[0-9a-f-]{36}\.(jpg|jpeg|png|webp|gif|heic)$/;

// "pending": saved from photos only, Hermes hasn't read them yet (name and
// expiration_date are "" until then). "failed": Hermes couldn't read them;
// the photos are kept so the user can retry. "ready": a normal product.
export type ProductStatus = "pending" | "ready" | "failed";

export type ProductRow = {
  id: string;
  name: string;
  expiration_date: string; // YYYY-MM-DD, "" while pending/failed
  image_file: string | null; // thumbnail (first photo)
  quantity: number;
  created_at: string;
  status: ProductStatus;
  date_estimated: number; // 1 = Hermes guessed a typical shelf life
  pending_images: string | null; // JSON array of extra photos still to read
};

export type Product = {
  id: string;
  name: string | null;
  expiration_date: string | null;
  quantity: number;
  image_url: string | null;
  status: ProductStatus;
  date_estimated: boolean;
};

let db: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (db) return db;
  mkdirSync(IMAGES_DIR, { recursive: true });
  db = new DatabaseSync(path.join(DATA_DIR, "fridge.db"));
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      expiration_date TEXT NOT NULL,
      image_file TEXT,
      quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity >= 1),
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
    CREATE INDEX IF NOT EXISTS products_expiration ON products (expiration_date);
  `);
  // Columns added after the first version (2026-12-05: background recognition).
  const columns = new Set(
    (db.prepare("PRAGMA table_info(products)").all() as { name: string }[]).map(
      (c) => c.name
    )
  );
  if (!columns.has("status")) {
    db.exec("ALTER TABLE products ADD COLUMN status TEXT NOT NULL DEFAULT 'ready'");
  }
  if (!columns.has("date_estimated")) {
    db.exec("ALTER TABLE products ADD COLUMN date_estimated INTEGER NOT NULL DEFAULT 0");
  }
  if (!columns.has("pending_images")) {
    db.exec("ALTER TABLE products ADD COLUMN pending_images TEXT");
  }
  return db;
}

export function toProduct(row: ProductRow): Product {
  return {
    id: row.id,
    name: row.name || null,
    expiration_date: row.expiration_date || null,
    quantity: row.quantity,
    image_url: row.image_file ? `/api/images/${row.image_file}` : null,
    status: row.status,
    date_estimated: row.date_estimated === 1,
  };
}

/** All products: pending/failed first, then by expiration date. */
export function listProducts(): ProductRow[] {
  return getDb()
    .prepare(
      "SELECT * FROM products ORDER BY status = 'ready' ASC, expiration_date ASC, name COLLATE NOCASE ASC"
    )
    .all() as unknown as ProductRow[];
}

/** Only fully known products (name + date) — for Hermes and the status API. */
export function listReadyProducts(): ProductRow[] {
  return listProducts().filter((r) => r.status === "ready");
}

/** Photo files of a product: the thumbnail plus any not-yet-read extras. */
export function productImageFiles(row: ProductRow): string[] {
  let extra: unknown = [];
  try {
    extra = JSON.parse(row.pending_images ?? "[]");
  } catch {
    // ignore
  }
  return [
    row.image_file,
    ...(Array.isArray(extra) ? extra : []),
  ].filter((f): f is string => typeof f === "string" && IMAGE_FILE_RE.test(f));
}

export function getProduct(id: string): ProductRow | undefined {
  return getDb().prepare("SELECT * FROM products WHERE id = ?").get(id) as
    | ProductRow
    | undefined;
}

export function removeImageFile(file: string | null) {
  if (!file || !IMAGE_FILE_RE.test(file)) return;
  rmSync(path.join(IMAGES_DIR, file), { force: true });
}

export function isValidDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function normalizeName(value: unknown): string {
  return typeof value === "string"
    ? value.trim().replace(/\s+/g, " ").slice(0, 120)
    : "";
}
