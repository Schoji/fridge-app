import { NextResponse, type NextRequest } from "next/server";
import {
  getDb,
  getProduct,
  isValidDate,
  normalizeName,
  productImageFiles,
  removeImageFile,
  toProduct,
} from "@/lib/db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

// JSON body: any of { name, expiration_date (YYYY-MM-DD), quantity }
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { id } = await params;
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Niepoprawne dane." }, { status: 400 });
  }

  const sets: string[] = [];
  const values: (string | number)[] = [];

  if (body.name !== undefined) {
    const name = normalizeName(body.name);
    if (!name) {
      return NextResponse.json({ error: "Niepoprawna nazwa." }, { status: 400 });
    }
    sets.push("name = ?");
    values.push(name);
  }
  if (body.expiration_date !== undefined) {
    if (!isValidDate(body.expiration_date)) {
      return NextResponse.json({ error: "Niepoprawna data ważności." }, { status: 400 });
    }
    sets.push("expiration_date = ?", "date_estimated = 0");
    values.push(body.expiration_date);
  }
  if (body.quantity !== undefined) {
    const quantity = Number(body.quantity);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) {
      return NextResponse.json({ error: "Niepoprawna ilość." }, { status: 400 });
    }
    sets.push("quantity = ?");
    values.push(quantity);
  }
  if (sets.length === 0) {
    return NextResponse.json({ error: "Nic do zmiany." }, { status: 400 });
  }

  const result = getDb()
    .prepare(`UPDATE products SET ${sets.join(", ")} WHERE id = ?`)
    .run(...values, id);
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
  for (const file of productImageFiles(row)) removeImageFile(file);
  return new NextResponse(null, { status: 204 });
}
