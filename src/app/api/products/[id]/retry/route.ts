import { NextResponse, type NextRequest } from "next/server";
import { getDb, getProduct, toProduct } from "@/lib/db";
import { enqueueRecognition } from "@/lib/recognition-queue";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Sends a photo-only product that Hermes couldn't read back to the queue.
export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const result = getDb()
    .prepare("UPDATE products SET status = 'pending' WHERE id = ? AND status = 'failed'")
    .run(id);
  if (result.changes === 0) {
    return NextResponse.json({ error: "Nie ma czego ponawiać." }, { status: 409 });
  }
  enqueueRecognition(id);
  return NextResponse.json(toProduct(getProduct(id)!), { status: 202 });
}
