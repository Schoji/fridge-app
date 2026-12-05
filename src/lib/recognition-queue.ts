import { readFileSync } from "node:fs";
import path from "node:path";
import {
  IMAGES_DIR,
  getDb,
  getProduct,
  listProducts,
  productImageFiles,
  removeImageFile,
} from "@/lib/db";
import { todayInWarsaw } from "@/lib/hermes";
import { recognizeImages, type ImageInput } from "@/lib/recognize";

// Background recognition for products saved from photos only ("pending").
// The quick-add flow returns right after the upload; this queue then asks
// Hermes one product at a time and fills in name + date. It lives in the
// Next.js server process: if the process restarts, pending products are
// picked up again on the next GET /api/products (resumePendingRecognitions).

const ATTEMPTS = 3;
const RETRY_DELAY_MS = 5_000;
// Used when Hermes names the product but gives no date at all.
const FALLBACK_SHELF_DAYS = 7;

const TYPE_BY_EXT: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  heic: "image/heic",
};

// Shared through globalThis: Next can load this module once per route bundle,
// and there must be a single queue per process.
type QueueState = { queue: string[]; running: boolean; resumed: boolean };
const state: QueueState = ((globalThis as { __fridgeRecognition?: QueueState })
  .__fridgeRecognition ??= { queue: [], running: false, resumed: false });

export function enqueueRecognition(id: string) {
  if (!state.queue.includes(id)) state.queue.push(id);
  void drain();
}

/** Re-queues products left pending by a previous process (once per process). */
export function resumePendingRecognitions() {
  if (state.resumed) return;
  state.resumed = true;
  for (const row of listProducts()) {
    if (row.status === "pending") enqueueRecognition(row.id);
  }
}

async function drain() {
  if (state.running) return;
  state.running = true;
  try {
    while (state.queue.length) {
      const id = state.queue.shift()!;
      try {
        await processProduct(id);
      } catch (err) {
        console.error("recognition-queue: unexpected error", id, err);
      }
    }
  } finally {
    state.running = false;
  }
}

function addDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

async function processProduct(id: string) {
  const row = getProduct(id);
  if (!row || row.status !== "pending") return;

  const files = productImageFiles(row);
  const images: ImageInput[] = [];
  for (const file of files) {
    try {
      images.push({
        type: TYPE_BY_EXT[file.split(".").pop()!] ?? "image/jpeg",
        data: readFileSync(path.join(IMAGES_DIR, file)),
      });
    } catch {
      // a missing file just means one photo fewer
    }
  }

  let result = null;
  for (let attempt = 1; attempt <= ATTEMPTS && images.length; attempt++) {
    try {
      result = await recognizeImages(images, `recognize-bg ${id.slice(0, 8)}`);
      break;
    } catch (err) {
      console.error(`recognition-queue: attempt ${attempt} failed for ${id}`, err);
      if (attempt < ATTEMPTS) {
        await new Promise((r) => setTimeout(r, RETRY_DELAY_MS * attempt));
      }
    }
  }

  const db = getDb();
  if (!result || (!result.name && !result.expiration_date)) {
    db.prepare(
      "UPDATE products SET status = 'failed' WHERE id = ? AND status = 'pending'"
    ).run(id);
    return;
  }

  const date = result.expiration_date ?? addDays(todayInWarsaw(), FALLBACK_SHELF_DAYS);
  const estimated = !result.expiration_date || result.date_estimated;
  const update = db
    .prepare(
      `UPDATE products
         SET name = ?, expiration_date = ?, quantity = ?, date_estimated = ?,
             status = 'ready', pending_images = NULL
       WHERE id = ? AND status = 'pending'`
    )
    .run(
      result.name ?? "Nierozpoznany produkt",
      date,
      result.quantity || 1,
      estimated ? 1 : 0,
      id
    );

  // The extra photos were only needed for reading; the thumbnail stays.
  // (If the product was deleted meanwhile, DELETE already removed them.)
  if (update.changes === 1) {
    for (const file of files.slice(1)) removeImageFile(file);
  }
}
