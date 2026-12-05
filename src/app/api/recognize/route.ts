import { NextResponse, type NextRequest } from "next/server";
import { HermesError } from "@/lib/hermes";
import { MAX_IMAGES, UnreadableAnswer, recognizeImages } from "@/lib/recognize";

// Reads 1–3 photos of a product through Hermes and returns the product name +
// expiration date, so the manual /add form can be prefilled.

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_IMAGE_BYTES = 5_000_000;
// Hermes rejects bodies over 10 MB and base64 adds a third.
const MAX_TOTAL_BYTES = 7_000_000;

export async function POST(request: NextRequest) {
  // multipart: one or more `image` fields, all photos of the same product
  let images: File[] = [];
  try {
    const form = await request.formData();
    images = form.getAll("image").filter((v): v is File => v instanceof File);
  } catch {
    // fall through
  }
  if (!images.length || images.some((img) => !img.type.startsWith("image/"))) {
    return NextResponse.json({ error: "Brak zdjęcia" }, { status: 400 });
  }
  if (images.length > MAX_IMAGES) {
    return NextResponse.json(
      { error: `Maksymalnie ${MAX_IMAGES} zdjęcia` },
      { status: 400 }
    );
  }
  if (
    images.some((img) => img.size > MAX_IMAGE_BYTES) ||
    images.reduce((sum, img) => sum + img.size, 0) > MAX_TOTAL_BYTES
  ) {
    return NextResponse.json({ error: "Zdjęcia są za duże" }, { status: 413 });
  }

  try {
    const result = await recognizeImages(
      await Promise.all(
        images.map(async (img) => ({ type: img.type, data: Buffer.from(await img.arrayBuffer()) }))
      )
    );
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof HermesError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    if (err instanceof UnreadableAnswer) {
      return NextResponse.json({ error: err.message }, { status: 502 });
    }
    throw err;
  }
}
