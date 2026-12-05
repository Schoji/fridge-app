"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { motion } from "framer-motion";
import imageCompression from "browser-image-compression";

function BackIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      className="w-6 h-6"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M19 12H5M12 19l-7-7 7-7" />
    </svg>
  );
}

function CameraIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      className="w-8 h-8"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
      <circle cx="12" cy="13" r="4" />
    </svg>
  );
}

type ProductName = {
  name: string;
};

type Recognized = {
  name: string | null;
  expiration_date: string | null;
  date_estimated: boolean;
  quantity: number;
};

type RecognizeNote = { tone: "info" | "warn" | "error"; text: string };

type Photo = { file: File; url: string };

// Several photos of the same product (front, the spot with the date, …) go
// to Hermes together; the first one becomes the product's thumbnail.
const MAX_PHOTOS = 3;

function normalizeProductName(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

function uniqueSortedNames(names: string[]): string[] {
  const unique = new Map<string, string>();

  names.forEach((name) => {
    const normalized = normalizeProductName(name);
    if (!normalized) return;
    const key = normalized.toLocaleLowerCase("pl-PL");
    if (!unique.has(key)) unique.set(key, normalized);
  });

  return [...unique.values()].sort((a, b) =>
    a.localeCompare(b, "pl", { sensitivity: "base" })
  );
}

export default function AddPage() {
  const [name, setName] = useState("");
  const [expirationDate, setExpirationDate] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [knownProductNames, setKnownProductNames] = useState<string[]>([]);
  const [compressing, setCompressing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [recognizing, setRecognizing] = useState(false);
  const [recognizeNote, setRecognizeNote] = useState<RecognizeNote | null>(
    null
  );
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Fields still holding a value Hermes filled in (or empty) may be
  // overwritten by the next recognition; anything typed by hand is kept.
  const nameIsAuto = useRef(true);
  const dateIsAuto = useRef(true);
  const quantityIsAuto = useRef(true);
  // Ignore answers for a photo that was already replaced or removed.
  const recognizeRequest = useRef(0);
  const router = useRouter();

  const suggestedProductNames = useMemo(() => {
    const currentName = normalizeProductName(name).toLocaleLowerCase("pl-PL");
    return knownProductNames.filter(
      (productName) =>
        productName.toLocaleLowerCase("pl-PL") !== currentName
    );
  }, [knownProductNames, name]);

  useEffect(() => {
    fetch("/api/products", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : []))
      .then((products: ProductName[]) =>
        setKnownProductNames(uniqueSortedNames(products.map((p) => p.name)))
      )
      .catch(() => {});
  }, []);

  // Free the preview URLs when leaving the page.
  const photosRef = useRef<Photo[]>([]);
  photosRef.current = photos;
  useEffect(() => {
    return () => photosRef.current.forEach((p) => URL.revokeObjectURL(p.url));
  }, []);

  async function handleImageChange(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = [...(e.target.files ?? [])];
    e.target.value = ""; // allow picking the same file again later
    if (!picked.length) return;

    const room = MAX_PHOTOS - photos.length;
    const files = picked.slice(0, room);
    setCompressing(true);
    setError("");
    try {
      const compressed = await Promise.all(
        files.map((file) =>
          imageCompression(file, {
            maxSizeMB: 0.5,
            maxWidthOrHeight: 1200,
            useWebWorker: true,
          })
        )
      );
      const next = [
        ...photos,
        ...compressed.map((file) => ({ file, url: URL.createObjectURL(file) })),
      ];
      setPhotos(next);
      setCompressing(false);
      if (picked.length > room) {
        setError(`Maksymalnie ${MAX_PHOTOS} zdjęcia — wziąłem pierwsze.`);
      }
      void recognize(next.map((p) => p.file));
    } catch {
      setError("Nie udało się przetworzyć zdjęcia.");
      setCompressing(false);
    }
  }

  function removePhoto(index: number) {
    const removed = photos[index];
    const next = photos.filter((_, i) => i !== index);
    URL.revokeObjectURL(removed.url);
    setPhotos(next);
    if (next.length) {
      void recognize(next.map((p) => p.file));
    } else {
      recognizeRequest.current++;
      setRecognizing(false);
      setRecognizeNote(null);
    }
  }

  async function recognize(files: File[]) {
    const requestId = ++recognizeRequest.current;
    setRecognizing(true);
    setRecognizeNote(null);

    try {
      const body = new FormData();
      files.forEach((file, i) => body.append("image", file, file.name || `photo-${i + 1}.jpg`));
      const res = await fetch("/api/recognize", { method: "POST", body });
      const data = await res.json().catch(() => null);
      if (requestId !== recognizeRequest.current) return;

      if (!res.ok || !data) {
        setRecognizeNote({
          tone: "error",
          text: `${data?.error ?? "Nie udało się rozpoznać zdjęcia"} — wpisz dane ręcznie.`,
        });
        return;
      }

      const result = data as Recognized;
      if (!result.name && !result.expiration_date) {
        setRecognizeNote({
          tone: "error",
          text: "Hermes nie rozpoznał produktu — wpisz dane ręcznie.",
        });
        return;
      }

      if (result.name && nameIsAuto.current) {
        setName(result.name);
        nameIsAuto.current = true;
      }
      if (result.expiration_date && dateIsAuto.current) {
        setExpirationDate(result.expiration_date);
        dateIsAuto.current = true;
      }
      if (quantityIsAuto.current) setQuantity(result.quantity || 1);

      if (!result.expiration_date) {
        setRecognizeNote({
          tone: "warn",
          text: "Nie znalazłem daty ważności — uzupełnij ją.",
        });
      } else if (result.date_estimated) {
        setRecognizeNote({
          tone: "warn",
          text:
            files.length < MAX_PHOTOS
              ? "Daty nie widać — wpisałem typowy termin. Możesz dorzucić zdjęcie daty."
              : "Daty nie widać — wpisałem typowy termin, sprawdź.",
        });
      } else {
        setRecognizeNote({
          tone: "info",
          text: "Odczytane z etykiety — sprawdź i dodaj.",
        });
      }
    } catch {
      if (requestId !== recognizeRequest.current) return;
      setRecognizeNote({
        tone: "error",
        text: "Hermes jest niedostępny — wpisz dane ręcznie.",
      });
    } finally {
      if (requestId === recognizeRequest.current) setRecognizing(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");

    const trimmedName = normalizeProductName(name);
    if (!trimmedName) {
      setError("Wpisz nazwę produktu.");
      setLoading(false);
      return;
    }

    const body = new FormData();
    body.append("name", trimmedName);
    body.append("expiration_date", expirationDate);
    body.append("quantity", String(quantity));
    const thumbnail = photos[0]?.file;
    if (thumbnail) body.append("image", thumbnail, thumbnail.name || "photo.jpg");

    try {
      const res = await fetch("/api/products", { method: "POST", body });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setError(data?.error ?? "Nie udało się zapisać produktu. Spróbuj ponownie.");
        setLoading(false);
        return;
      }
    } catch {
      setError("Brak połączenia z lodówką. Spróbuj ponownie.");
      setLoading(false);
      return;
    }

    router.push("/");
  }

  return (
    <div>
      <div className="max-w-md md:max-w-3xl mx-auto px-5 md:px-8 pt-[calc(3.5rem+env(safe-area-inset-top))] md:pt-[calc(3rem+env(safe-area-inset-top))] pb-10">
        {/* Header */}
        <motion.div
          className="flex items-center gap-3 mb-8"
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: "easeOut" }}
        >
          <button
            onClick={() => router.back()}
            className="text-ciemny hover:text-fiolet active:text-fiolet -ml-1 p-1"
            aria-label="Wróć"
          >
            <BackIcon />
          </button>
          <h1 className="text-2xl font-bold text-ciemny">
            Dodaj produkt
          </h1>
        </motion.div>

        <motion.form
          onSubmit={handleSubmit}
          className="flex flex-col gap-5 md:grid md:grid-cols-2 md:gap-8 md:items-start"
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, delay: 0.1, ease: "easeOut" }}
        >
          {/* Photo */}
          <div>
            <label className="block text-xs font-bold text-szary mb-1.5">
              Zdjęcia{" "}
              <span className="text-szary/70 font-normal">
                (do {MAX_PHOTOS}, np. przód i data — Hermes odczyta nazwę i datę)
              </span>
            </label>

            {photos.length === 0 ? (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={compressing}
                className="w-full h-36 md:h-auto md:aspect-square rounded-[20px] border-[1.5px] border-dashed border-fiolet bg-jasny flex flex-col items-center justify-center gap-2 text-ciemny font-semibold hover:border-solid active:border-solid disabled:opacity-50"
              >
                <CameraIcon />
                <span className="text-sm">
                  {compressing
                    ? "Przetwarzanie..."
                    : "Zrób zdjęcie albo wybierz z galerii"}
                </span>
              </button>
            ) : (
              <div className="relative">
                <div className="grid grid-cols-3 gap-2">
                  {photos.map((photo, i) => (
                    <div
                      key={photo.url}
                      className="relative aspect-square rounded-2xl overflow-hidden bg-jasny"
                    >
                      <Image
                        src={photo.url}
                        alt={`Zdjęcie ${i + 1}`}
                        width={240}
                        height={240}
                        className="w-full h-full object-cover"
                      />
                      {i === 0 && photos.length > 1 && (
                        <span className="absolute left-1.5 bottom-1.5 px-2 py-0.5 rounded-full bg-black/55 text-white text-[10px] font-semibold">
                          Miniatura
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => removePhoto(i)}
                        className="absolute top-1.5 right-1.5 w-7 h-7 bg-black/60 rounded-full flex items-center justify-center text-white hover:bg-black/80 active:bg-black/80"
                        aria-label={`Usuń zdjęcie ${i + 1}`}
                      >
                        <svg
                          xmlns="http://www.w3.org/2000/svg"
                          className="w-3.5 h-3.5"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth={2.5}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M18 6L6 18M6 6l12 12" />
                        </svg>
                      </button>
                    </div>
                  ))}
                  {photos.length < MAX_PHOTOS && (
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={compressing}
                      className="aspect-square rounded-2xl border-[1.5px] border-dashed border-fiolet bg-jasny flex flex-col items-center justify-center gap-1 text-ciemny text-[11px] font-semibold hover:border-solid active:border-solid disabled:opacity-50"
                    >
                      <span className="text-2xl leading-none font-normal">+</span>
                      {compressing ? "Przetwarzanie…" : "Dodaj zdjęcie"}
                    </button>
                  )}
                </div>
                {recognizing && (
                  <div className="absolute inset-0 rounded-2xl bg-black/55 flex flex-col items-center justify-center gap-3 text-white">
                    <span className="w-7 h-7 rounded-full border-2 border-white/30 border-t-white animate-spin" />
                    <span className="text-sm">
                      {photos.length > 1 ? "Hermes czyta zdjęcia…" : "Hermes czyta etykietę…"}
                    </span>
                  </div>
                )}
              </div>
            )}

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={handleImageChange}
              className="hidden"
            />

            {recognizeNote && (
              <p
                className={`text-sm mt-2 ${
                  recognizeNote.tone === "error"
                    ? "text-po"
                    : recognizeNote.tone === "warn"
                      ? "text-konczy"
                      : "text-szary"
                }`}
              >
                {recognizeNote.text}
              </p>
            )}
          </div>

          {/* Fields: below the photo on phones, next to it on wide screens */}
          <div className="flex flex-col gap-5">
          {/* Name */}
          <div>
            <label className="block text-xs font-bold text-szary mb-1.5">
              Nazwa
            </label>
            <input
              type="text"
              placeholder="np. mleko"
              value={name}
              onChange={(e) => {
                nameIsAuto.current = e.target.value.trim() === "";
                setName(e.target.value);
              }}
              list="product-name-suggestions"
              autoComplete="off"
              required
              className="w-full px-4 py-3.5 rounded-2xl border-[1.5px] border-ramka bg-karta text-tekst text-base placeholder:text-szary focus:outline-none focus:border-fiolet"
            />
            <datalist id="product-name-suggestions">
              {suggestedProductNames.map((productName) => (
                <option key={productName} value={productName} />
              ))}
            </datalist>
          </div>

          {/* Expiration date */}
          <div>
            <label className="block text-xs font-bold text-szary mb-1.5">
              Data ważności
            </label>
            <input
              type="date"
              value={expirationDate}
              onChange={(e) => {
                dateIsAuto.current = e.target.value === "";
                setExpirationDate(e.target.value);
              }}
              required
              className="w-full px-4 py-3.5 rounded-2xl border-[1.5px] border-ramka bg-karta text-tekst text-base focus:outline-none focus:border-fiolet"
            />
          </div>

          {/* Quantity */}
          <div>
            <label className="block text-xs font-bold text-szary mb-1.5">
              Ilość sztuk
            </label>
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={() => {
                  quantityIsAuto.current = false;
                  setQuantity((q) => Math.max(1, q - 1));
                }}
                disabled={quantity <= 1}
                className="w-12 h-12 rounded-2xl border-[1.5px] border-ramka bg-karta text-ciemny text-2xl font-semibold flex items-center justify-center hover:bg-jasny active:bg-jasny disabled:opacity-30 disabled:hover:bg-karta disabled:active:bg-karta"
                aria-label="Zmniejsz ilość"
              >
                −
              </button>
              <span
                className="min-w-[2.5rem] text-center text-2xl font-bold text-tekst tabular-nums"
                aria-live="polite"
              >
                {quantity}
              </span>
              <button
                type="button"
                onClick={() => {
                  quantityIsAuto.current = false;
                  setQuantity((q) => q + 1);
                }}
                className="w-12 h-12 rounded-2xl border-[1.5px] border-ramka bg-karta text-ciemny text-2xl font-semibold flex items-center justify-center hover:bg-jasny active:bg-jasny"
                aria-label="Zwiększ ilość"
              >
                +
              </button>
            </div>
          </div>

          {error && <p className="text-po text-sm">{error}</p>}

          <button
            type="submit"
            disabled={loading || compressing || recognizing}
            className="w-full py-4 rounded-[18px] bg-fiolet text-white font-bold text-base disabled:opacity-50 mt-1 active:scale-[0.98] transition-transform shadow-[0_8px_20px_rgba(137,112,152,0.35)]"
          >
            {loading ? "Zapisywanie..." : "Dodaj produkt"}
          </button>
          </div>
        </motion.form>
      </div>
    </div>
  );
}
