import { NextResponse, type NextRequest } from "next/server";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { IMAGES_DIR, IMAGE_FILE_RE } from "@/lib/db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const TYPE_BY_EXT: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  heic: "image/heic",
};

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ file: string }> }
) {
  const { file } = await params;
  if (!IMAGE_FILE_RE.test(file)) {
    return new NextResponse(null, { status: 404 });
  }

  try {
    const data = await readFile(path.join(IMAGES_DIR, file));
    const ext = file.split(".").pop()!;
    return new NextResponse(new Uint8Array(data), {
      headers: {
        "Content-Type": TYPE_BY_EXT[ext] ?? "application/octet-stream",
        // File names are random UUIDs and never reused.
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  } catch {
    return new NextResponse(null, { status: 404 });
  }
}
