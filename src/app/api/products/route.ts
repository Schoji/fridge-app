import { NextResponse, type NextRequest } from "next/server";
import { writeFileSync } from "node:fs";
import path from "node:path";
import {
  IMAGES_DIR,
  getDb,
  getProduct,
  isValidDate,
  listProducts,
  normalizeName,
  toProduct,
} from "@/lib/db";
import { enqueueRecognition, resumePendingRecognitions } from "@/lib/recognition-queue";
import { MAX_IMAGES } from "@/lib/recognize";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_IMAGE_BYTES = 5_000_000;
const MAX_TOTAL_BYTES = 7_000_000; // see /api/recognize
const EXT_BY_TYPE: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/heic": "heic",
};

export async function GET() {
  // Pick up photo-only products a previous server process didn't finish.
  resumePendingRecognitions();
  return NextResponse.json(listProducts().map(toProduct));
}

async function saveImage(image: File): Promise<string> {
  const file = `${crypto.randomUUID()}.${EXT_BY_TYPE[image.type]}`;
  writeFileSync(path.join(IMAGES_DIR, file), Buffer.from(await image.arrayBuffer()));
  return file;
}

// Quick add: only photos (1–3 `image` fields, same product). The product is
// saved as "pending" right away and Hermes reads the photos in the background.
async function createFromPhotos(images: File[]) {
  if (images.length > MAX_IMAGES) {
    return NextResponse.json({ error: `Maksymalnie ${MAX_IMAGES} zdjęcia.` }, { status: 400 });
  }
  if (images.some((img) => !EXT_BY_TYPE[img.type])) {
    return NextResponse.json({ error: "Nieobsługiwany format zdjęcia." }, { status: 400 });
  }
  if (
    images.some((img) => img.size > MAX_IMAGE_BYTES) ||
    images.reduce((sum, img) => sum + img.size, 0) > MAX_TOTAL_BYTES
  ) {
    return NextResponse.json({ error: "Zdjęcia są za duże." }, { status: 413 });
  }

  const db = getDb();
  const id = crypto.randomUUID();
  const files = await Promise.all(images.map(saveImage));
  db.prepare(
    `INSERT INTO products (id, name, expiration_date, image_file, quantity, status, pending_images)
     VALUES (?, '', '', ?, 1, 'pending', ?)`
  ).run(id, files[0], files.length > 1 ? JSON.stringify(files.slice(1)) : null);

  enqueueRecognition(id);
  return NextResponse.json(toProduct(getProduct(id)!), { status: 202 });
}

// multipart/form-data, either
//   name, expiration_date (YYYY-MM-DD), quantity, image?  — manual add, or
//   image (1–3×) without a name                          — quick add from photos
export async function POST(request: NextRequest) {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "Niepoprawne dane" }, { status: 400 });
  }

  if (form.get("name") === null) {
    const images = form
      .getAll("image")
      .filter((v): v is File => v instanceof File && v.size > 0);
    if (!images.length) {
      return NextResponse.json({ error: "Brak zdjęcia." }, { status: 400 });
    }
    return createFromPhotos(images);
  }

  const name = normalizeName(form.get("name"));
  const expirationDate = form.get("expiration_date");
  const quantity = Number(form.get("quantity") ?? 1);

  if (!name) {
    return NextResponse.json({ error: "Wpisz nazwę produktu." }, { status: 400 });
  }
  if (!isValidDate(expirationDate)) {
    return NextResponse.json({ error: "Niepoprawna data ważności." }, { status: 400 });
  }
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) {
    return NextResponse.json({ error: "Niepoprawna ilość." }, { status: 400 });
  }

  const db = getDb(); // also creates DATA_DIR/images on first use
  const id = crypto.randomUUID();
  let imageFile: string | null = null;

  const image = form.get("image");
  if (image instanceof File && image.size > 0) {
    const ext = EXT_BY_TYPE[image.type];
    if (!ext) {
      return NextResponse.json({ error: "Nieobsługiwany format zdjęcia." }, { status: 400 });
    }
    if (image.size > MAX_IMAGE_BYTES) {
      return NextResponse.json({ error: "Zdjęcie jest za duże." }, { status: 413 });
    }
    imageFile = await saveImage(image);
  }

  db
    .prepare(
      "INSERT INTO products (id, name, expiration_date, image_file, quantity) VALUES (?, ?, ?, ?, ?)"
    )
    .run(id, name, expirationDate, imageFile, quantity);

  return NextResponse.json(toProduct(getProduct(id)!), { status: 201 });
}
