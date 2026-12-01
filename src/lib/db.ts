import { DatabaseSync } from "node:sqlite";
import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";

// Single-file SQLite database + an images folder, both under DATA_DIR
// (a bind mount on the host in production, ./data in local dev).

export const DATA_DIR = path.resolve(process.env.DATA_DIR ?? "./data");
export const IMAGES_DIR = path.join(DATA_DIR, "images");
export const IMAGE_FILE_RE = /^[0-9a-f-]{36}\.(jpg|jpeg|png|webp|gif|heic)$/;

export type ProductRow = {
  id: string;
  name: string;
  expiration_date: string; // YYYY-MM-DD
  image_file: string | null;
  quantity: number;
  created_at: string;
};

export type Product = Omit<ProductRow, "image_file" | "created_at"> & {
  image_url: string | null;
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
  return db;
}

export function toProduct(row: ProductRow): Product {
  return {
    id: row.id,
    name: row.name,
    expiration_date: row.expiration_date,
    quantity: row.quantity,
    image_url: row.image_file ? `/api/images/${row.image_file}` : null,
  };
}

export function listProducts(): ProductRow[] {
  return getDb()
    .prepare(
      "SELECT * FROM products ORDER BY expiration_date ASC, name COLLATE NOCASE ASC"
    )
    .all() as unknown as ProductRow[];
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
