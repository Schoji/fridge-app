import { NextResponse, type NextRequest } from "next/server";
import { getDb, getProduct, removeImageFile, toProduct } from "@/lib/db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

// JSON body: { quantity: number }
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { id } = await params;
  const body = await request.json().catch(() => null);
  const quantity = Number(body?.quantity);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) {
    return NextResponse.json({ error: "Niepoprawna ilość." }, { status: 400 });
  }

  const result = getDb()
    .prepare("UPDATE products SET quantity = ? WHERE id = ?")
    .run(quantity, id);
  if (result.changes === 0) {
    return NextResponse.json({ error: "Nie ma takiego produktu." }, { status: 404 });
  }
  return NextResponse.json(toProduct(getProduct(id)!));
}

export async function DELETE(_request: NextRequest, { params }: Ctx) {
  const { id } = await params;
  const row = getProduct(id);
  if (!row) return new NextResponse(null, { status: 204 });

  getDb().prepare("DELETE FROM products WHERE id = ?").run(id);
  removeImageFile(row.image_file);
  return new NextResponse(null, { status: 204 });
}
