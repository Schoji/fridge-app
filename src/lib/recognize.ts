import { askHermes, extractJson, todayInWarsaw } from "@/lib/hermes";

// Reading product photos through Hermes: used by the /add form
// (/api/recognize) and by the background queue for photo-only products.

export const MAX_IMAGES = 3;

export type ImageInput = { type: string; data: Buffer };

export type Recognized = {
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

export class UnreadableAnswer extends Error {}

/** Sends 1–3 photos of the same product to Hermes; throws HermesError / UnreadableAnswer. */
export async function recognizeImages(images: ImageInput[], tag = "recognize"): Promise<Recognized> {
  const question =
    images.length > 1
      ? `Co to za produkt i jaka jest jego data ważności? (${images.length} zdjęcia tego samego produktu)`
      : "Co to za produkt i jaka jest jego data ważności?";
  const content = await askHermes(
    systemPrompt(todayInWarsaw()),
    [
      { type: "text", text: question },
      ...images.map((img) => ({
        type: "image_url" as const,
        image_url: { url: `data:${img.type};base64,${img.data.toString("base64")}` },
      })),
    ],
    tag
  );
  const result = parseResult(content);
  if (!result) {
    console.error(`${tag}: unparseable answer:`, content.slice(0, 500));
    throw new UnreadableAnswer("Nie udało się odczytać odpowiedzi");
  }
  return result;
}
