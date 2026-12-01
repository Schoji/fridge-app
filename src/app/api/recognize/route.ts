import { NextResponse, type NextRequest } from "next/server";
import { HermesError, askHermes, extractJson, todayInWarsaw } from "@/lib/hermes";

// Reads a product photo through Hermes and returns the product name +
// expiration date, so the /add form can be prefilled.

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_IMAGE_BYTES = 5_000_000;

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
  let image: File | null = null;
  try {
    const form = await request.formData();
    const value = form.get("image");
    if (value instanceof File) image = value;
  } catch {
    // fall through
  }
  if (!image || !image.type.startsWith("image/")) {
    return NextResponse.json({ error: "Brak zdjęcia" }, { status: 400 });
  }
  if (image.size > MAX_IMAGE_BYTES) {
    return NextResponse.json({ error: "Zdjęcie jest za duże" }, { status: 413 });
  }

  const b64 = Buffer.from(await image.arrayBuffer()).toString("base64");
  const dataUrl = `data:${image.type};base64,${b64}`;

  try {
    const content = await askHermes(
      systemPrompt(todayInWarsaw()),
      [
        { type: "text", text: "Co to za produkt i jaka jest jego data ważności?" },
        { type: "image_url", image_url: { url: dataUrl } },
      ],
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
