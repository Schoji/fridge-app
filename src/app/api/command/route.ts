import { NextResponse, type NextRequest } from "next/server";
import { isValidDate, listReadyProducts, normalizeName, type ProductRow } from "@/lib/db";
import { HermesError, askHermes, extractJson, todayInWarsaw } from "@/lib/hermes";

// Free-text command box on the main page ("zjadłem 2 skyry", "wywal
// majonez", "ser jest ważny do piątku", "co się kończy?"). Hermes gets the
// inventory and the command and answers with proposed changes as JSON. This
// route only PROPOSES — nothing is written until the user taps "Zastosuj" and
// the client applies the changes through the normal product endpoints.

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_COMMAND_CHARS = 500;

type Snapshot = { name: string; expiration_date: string; quantity: number };

export type Change =
  | { type: "update"; id: string; before: Snapshot; after: Snapshot }
  | { type: "delete"; id: string; before: Snapshot }
  | { type: "add"; after: Snapshot };

function systemPrompt(today: string, rows: ProductRow[]): string {
  const list = rows.length
    ? rows
        .map((r, i) => `${i + 1} | ${r.name} | ${r.expiration_date} | ${r.quantity}`)
        .join("\n")
    : "(lodówka jest pusta)";

  return `Pomagasz prowadzić listę produktów w lodówce. Użytkownik pisze polecenie po polsku, a ty proponujesz zmiany na liście.
Nie używaj żadnych narzędzi, skilli ani pamięci — zmiany wprowadzi aplikacja po zatwierdzeniu przez użytkownika.
Odpowiedz WYŁĄCZNIE jednym obiektem JSON, bez markdown:
{"reply": string, "ops": [ ... ]}

Dzisiaj jest ${today} (Europe/Warsaw).

Lista produktów (nr | nazwa | data ważności | sztuk):
${list}

Możliwe operacje w "ops":
- {"op":"update","nr":N, "name"?: string, "expiration_date"?: "YYYY-MM-DD", "quantity"?: liczba ≥ 1} — podaj tylko zmieniane pola
- {"op":"delete","nr":N}
- {"op":"add","name": string, "expiration_date": "YYYY-MM-DD", "quantity": liczba ≥ 1}

Zasady:
- "zjadłem / zużyłem / wyrzuciłem X sztuk" → update z nowym quantity; gdy zostaje 0 → delete. "Zjadłem X" bez liczby = 1 sztuka.
- "wywal / usuń / skończyło się" → delete.
- Produkty dopasowuj luźno (odmiana, skróty, literówki, np. "skyry" → "Jogurt skyr"). Jeśli pasuje kilka pozycji i nie wiadomo którą — nie zgaduj: ops puste, w reply dopytaj.
- Daty względne ("do piątku", "za tydzień", "jutro") licz od dzisiaj. Dodając produkt bez podanej daty, oszacuj typowy termin w lodówce i napisz w reply, że to szacunek.
- Nie zmieniaj niczego, o co nie proszono.
- Pytanie bez polecenia zmiany (np. "co się kończy?", "co zjeść najpierw?") → odpowiedz w reply, ops puste.
- reply: krótko (1–2 zdania), po polsku, co proponujesz albo odpowiedź na pytanie.`;
}

function snapshot(r: ProductRow): Snapshot {
  return { name: r.name, expiration_date: r.expiration_date, quantity: r.quantity };
}

function validQuantity(q: unknown): q is number {
  return Number.isInteger(q) && (q as number) >= 1 && (q as number) <= 999;
}

/** Turns Hermes' ops into concrete, validated changes; anything malformed is dropped. */
function toChanges(ops: unknown, rows: ProductRow[]): Change[] {
  if (!Array.isArray(ops)) return [];
  const changes: Change[] = [];
  const touched = new Set<number>();

  for (const op of ops) {
    if (!op || typeof op !== "object") continue;
    const o = op as Record<string, unknown>;

    if (o.op === "add") {
      const name = normalizeName(o.name);
      const quantity = o.quantity === undefined ? 1 : Number(o.quantity);
      if (!name || !isValidDate(o.expiration_date) || !validQuantity(quantity)) continue;
      changes.push({ type: "add", after: { name, expiration_date: o.expiration_date, quantity } });
      continue;
    }

    const nr = Number(o.nr);
    if (!Number.isInteger(nr) || nr < 1 || nr > rows.length || touched.has(nr)) continue;
    const row = rows[nr - 1];

    if (o.op === "delete") {
      touched.add(nr);
      changes.push({ type: "delete", id: row.id, before: snapshot(row) });
    } else if (o.op === "update") {
      const after = snapshot(row);
      if (o.name !== undefined) {
        const name = normalizeName(o.name);
        if (name) after.name = name;
      }
      if (o.expiration_date !== undefined && isValidDate(o.expiration_date)) {
        after.expiration_date = o.expiration_date;
      }
      if (o.quantity !== undefined) {
        const q = Number(o.quantity);
        if (q === 0) {
          touched.add(nr);
          changes.push({ type: "delete", id: row.id, before: snapshot(row) });
          continue;
        }
        if (validQuantity(q)) after.quantity = q;
      }
      const before = snapshot(row);
      if (JSON.stringify(after) === JSON.stringify(before)) continue;
      touched.add(nr);
      changes.push({ type: "update", id: row.id, before, after });
    }
  }
  return changes;
}

// JSON body: { text: string }
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (!text) {
    return NextResponse.json({ error: "Napisz, co zmienić." }, { status: 400 });
  }
  if (text.length > MAX_COMMAND_CHARS) {
    return NextResponse.json({ error: "Za długie polecenie." }, { status: 400 });
  }

  const rows = listReadyProducts(); // products still being read have no name yet
  try {
    const content = await askHermes(
      systemPrompt(todayInWarsaw(), rows),
      `Polecenie użytkownika:\n"""\n${text}\n"""`,
      "command"
    );
    const raw = extractJson(content);
    if (!raw) {
      console.error("command: unparseable answer:", content.slice(0, 500));
      return NextResponse.json(
        { error: "Nie udało się odczytać odpowiedzi Hermesa" },
        { status: 502 }
      );
    }
    const reply =
      typeof raw.reply === "string" ? raw.reply.trim().slice(0, 600) : "";
    return NextResponse.json({ reply, changes: toChanges(raw.ops, rows) });
  } catch (err) {
    if (err instanceof HermesError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}
