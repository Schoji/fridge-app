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

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_IMAGE_BYTES = 5_000_000;
const EXT_BY_TYPE: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/heic": "heic",
};

export async function GET() {
  return NextResponse.json(listProducts().map(toProduct));
}

// multipart/form-data: name, expiration_date (YYYY-MM-DD), quantity, image?
export async function POST(request: NextRequest) {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "Niepoprawne dane" }, { status: 400 });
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
    imageFile = `${crypto.randomUUID()}.${ext}`;
    writeFileSync(
      path.join(IMAGES_DIR, imageFile),
      Buffer.from(await image.arrayBuffer())
    );
  }

  db
    .prepare(
      "INSERT INTO products (id, name, expiration_date, image_file, quantity) VALUES (?, ?, ?, ?, ?)"
    )
    .run(id, name, expirationDate, imageFile, quantity);

  return NextResponse.json(toProduct(getProduct(id)!), { status: 201 });
}
