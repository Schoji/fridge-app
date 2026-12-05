import { NextResponse, type NextRequest } from "next/server";
import { HermesError, askHermes, extractJson, todayInWarsaw } from "@/lib/hermes";

// Reads a product photo through Hermes and returns the product name +
// expiration date, so the /add form can be prefilled.

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_IMAGE_BYTES = 5_000_000;
const MAX_IMAGES = 3;
// Hermes rejects bodies over 10 MB and base64 adds a third.
const MAX_TOTAL_BYTES = 7_000_000;

type Recognized = {
  name: string | null;
  expiration_date: string | null; // YYYY-MM-DD
  date_estimated: boolean;
  quantity: number;
};

function systemPrompt(today: string): string {
  return `Odczytujesz etykiety produktów spożywczych ze zdjęć do aplikacji, która pilnuje dat ważności w lodówce.
Nie używaj żadnych narzędzi, skilli ani pamięci. Odpowiedz WYŁĄCZNIE jednym obiektem JSON, bez markdown i bez komentarza:
{"name": string | null, "expiration_date": "YYYY-MM-DD" | null, "date_estimated": boolean, "quantity": integer}

Zasady:
- Dzisiaj jest ${today} (strefa Europe/Warsaw).
- name: krótka polska nazwa, tak jak człowiek wpisałby ją do listy — rodzaj produktu + marka, np. "Serek wiejski Piątnica", "Mleko Łaciate 3,2%". Bez gramatury, chyba że odróżnia produkt. Jeśli na zdjęciu nie ma produktu spożywczego: null.
- expiration_date: data z napisu "należy spożyć do", "najlepiej spożyć przed", "termin przydatności", "exp", "best before" itp.
  - DD.MM.YYYY / DD.MM.YY → ta data.
  - DD.MM bez roku → najbliższa taka data nie wcześniejsza niż 30 dni przed dzisiaj.
  - MM.YYYY / MM/YY (bez dnia) → ostatni dzień tego miesiąca.
  - Nie myl daty ważności z datą produkcji ani numerem partii (L…).
- date_estimated: false, gdy datę odczytałeś z etykiety. Gdy daty nie widać albo jest nieczytelna — oszacuj typowy termin dla takiego produktu w lodówce, licząc od dzisiaj (np. świeże mięso 2 dni, wędlina plastry 5 dni, jogurt 14 dni, mleko UHT nieotwarte 3 miesiące) i ustaw true.
- quantity: ile sztuk tego produktu widać na zdjęciu (domyślnie 1).
- Możesz dostać kilka zdjęć TEGO SAMEGO produktu (np. przód z nazwą i spód/wieczko z datą) — połącz informacje ze wszystkich. quantity licz z jednego zdjęcia, nie sumuj zdjęć.
- Na zdjęciu kilka różnych produktów → opisz ten, który jest największy / na pierwszym planie.`;
}

function parseResult(text: string): Recognized | null {
  const raw = extractJson(text);
  if (!raw) return null;

  const name =
    typeof raw.name === "string" && raw.name.trim()
      ? raw.name.trim().replace(/\s+/g, " ").slice(0, 120)
      : null;

  let date: string | null = null;
  if (
    typeof raw.expiration_date === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(raw.expiration_date)
  ) {
    const [y, m, d] = raw.expiration_date.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (
      dt.getUTCFullYear() === y &&
      dt.getUTCMonth() === m - 1 &&
      dt.getUTCDate() === d &&
      y >= 2000 &&
      y <= 2100
    ) {
      date = raw.expiration_date;
    }
  }

  const q = Number(raw.quantity);
  const quantity = Number.isInteger(q) && q >= 1 && q <= 99 ? q : 1;

  return {
    name,
    expiration_date: date,
    date_estimated: date ? raw.date_estimated === true : false,
    quantity,
  };
}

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

  const imageParts = await Promise.all(
    images.map(async (img) => ({
      type: "image_url" as const,
      image_url: {
        url: `data:${img.type};base64,${Buffer.from(await img.arrayBuffer()).toString("base64")}`,
      },
    }))
  );
  const question =
    images.length > 1
      ? `Co to za produkt i jaka jest jego data ważności? (${images.length} zdjęcia tego samego produktu)`
      : "Co to za produkt i jaka jest jego data ważności?";

  try {
    const content = await askHermes(
      systemPrompt(todayInWarsaw()),
      [{ type: "text", text: question }, ...imageParts],
      "recognize"
    );
    const result = parseResult(content);
    if (!result) {
      console.error("recognize: unparseable answer:", content.slice(0, 500));
      return NextResponse.json(
        { error: "Nie udało się odczytać odpowiedzi" },
        { status: 502 }
      );
    }
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof HermesError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}
