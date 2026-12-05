"use client";

import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import imageCompression from "browser-image-compression";

// "Pstryk i lecę": the + button opens the camera straight away, the photos
// land in a bottom sheet, and "Wyślij" uploads them as a photo-only product.
// Hermes reads them on the server in the background, so the user never waits
// for recognition and can go straight to the next product.

const MAX_PHOTOS = 3;

type Photo = { url: string; file: Promise<File> };
type FailedUpload = { id: number; files: File[] };

export type QuickAddHandle = {
  openCamera: () => void;
  openGallery: () => void;
};

function compress(file: File): Promise<File> {
  return imageCompression(file, {
    maxSizeMB: 0.5,
    maxWidthOrHeight: 1200,
    useWebWorker: true,
  }).catch(() => file);
}

async function upload(files: File[]): Promise<boolean> {
  const body = new FormData();
  files.forEach((f, i) => body.append("image", f, f.name || `photo-${i + 1}.jpg`));
  try {
    const res = await fetch("/api/products", { method: "POST", body });
    return res.ok;
  } catch {
    return false;
  }
}

function CameraIcon({ className = "w-7 h-7" }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
      <circle cx="12" cy="13" r="4" />
    </svg>
  );
}

export default function QuickAdd({
  ref,
  onUploaded,
}: {
  ref: Ref<QuickAddHandle>;
  onUploaded: () => void;
}) {
  const cameraInput = useRef<HTMLInputElement>(null);
  const galleryInput = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [sentCount, setSentCount] = useState(0);
  const [uploading, setUploading] = useState(0);
  const [failed, setFailed] = useState<FailedUpload[]>([]);
  const [toast, setToast] = useState("");
  const toastTimer = useRef<number | undefined>(undefined);

  useImperativeHandle(ref, () => ({
    openCamera: () => cameraInput.current?.click(),
    openGallery: () => galleryInput.current?.click(),
  }));

  useEffect(() => () => window.clearTimeout(toastTimer.current), []);

  function showToast(text: string) {
    setToast(text);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 2200);
  }

  function addFiles(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = [...(e.target.files ?? [])];
    e.target.value = "";
    if (!picked.length) return;
    setPhotos((prev) => [
      ...prev,
      ...picked.slice(0, MAX_PHOTOS - prev.length).map((f) => ({
        url: URL.createObjectURL(f),
        file: compress(f),
      })),
    ]);
    setOpen(true);
  }

  function removePhoto(index: number) {
    setPhotos((prev) => {
      URL.revokeObjectURL(prev[index].url);
      return prev.filter((_, i) => i !== index);
    });
  }

  function clearPhotos() {
    photos.forEach((p) => URL.revokeObjectURL(p.url));
    setPhotos([]);
  }

  function startUpload(files: File[]) {
    setUploading((n) => n + 1);
    void upload(files).then((ok) => {
      setUploading((n) => n - 1);
      if (ok) {
        onUploaded();
      } else {
        setFailed((prev) => [...prev, { id: Date.now() + Math.random(), files }]);
      }
    });
  }

  // Called from a click handler; the camera for the next product must be
  // opened synchronously in it (browsers only allow it inside the tap).
  function send(next: boolean) {
    if (!photos.length) return;
    const pending = photos.map((p) => p.file);
    clearPhotos();
    setSentCount((n) => n + 1);
    void Promise.all(pending).then(startUpload);

    if (next) {
      cameraInput.current?.click();
    } else {
      close();
      showToast(sentCount > 0 ? `Wysłano ${sentCount + 1} produkty ✓` : "Wysłano ✓");
    }
  }

  function close() {
    clearPhotos();
    setOpen(false);
    setSentCount(0);
  }

  function retry(item: FailedUpload) {
    setFailed((prev) => prev.filter((f) => f.id !== item.id));
    startUpload(item.files);
  }

  return (
    <>
      <input
        ref={cameraInput}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={addFiles}
        className="hidden"
      />
      <input
        ref={galleryInput}
        type="file"
        accept="image/*"
        multiple
        onChange={addFiles}
        className="hidden"
      />

      {/* Upload status / failures, above the bottom bar */}
      <div className="fixed z-40 inset-x-0 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] md:bottom-24 flex flex-col items-center gap-2 px-4 pointer-events-none">
        <AnimatePresence>
          {failed.map((item) => (
            <motion.div
              key={item.id}
              className="pointer-events-auto flex items-center gap-3 rounded-full bg-tekst text-tlo pl-4 pr-1.5 py-1.5 text-sm shadow-karta"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 10 }}
            >
              Nie wysłało się
              <button
                onClick={() => retry(item)}
                className="rounded-full bg-fiolet text-white px-3 py-1 text-xs font-semibold"
              >
                Ponów
              </button>
              <button
                onClick={() => setFailed((prev) => prev.filter((f) => f.id !== item.id))}
                className="rounded-full px-2 py-1 text-xs opacity-70"
                aria-label="Odrzuć"
              >
                ✕
              </button>
            </motion.div>
          ))}
          {(toast || (!open && uploading > 0)) && (
            <motion.div
              key="toast"
              className="rounded-full bg-tekst text-tlo px-4 py-2 text-sm shadow-karta"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 10 }}
            >
              {toast || "Wysyłanie…"}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Bottom sheet */}
      <AnimatePresence>
        {open && (
          <>
            <motion.div
              key="backdrop"
              className="fixed inset-0 z-50 bg-[rgba(30,20,40,0.45)]"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={close}
            />
            <motion.div
              key="sheet"
              role="dialog"
              aria-label="Nowy produkt"
              className="fixed z-50 inset-x-0 bottom-0 bg-karta rounded-t-[30px] px-5 pt-2.5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] md:inset-x-auto md:left-1/2 md:-translate-x-1/2 md:w-[28rem] md:bottom-6 md:rounded-[30px] md:pb-6"
              initial={{ y: "105%" }}
              animate={{ y: 0 }}
              exit={{ y: "105%" }}
              transition={{ type: "tween", duration: 0.3, ease: [0.2, 0.9, 0.3, 1] }}
            >
              <div className="w-[42px] h-[5px] rounded-full bg-ramka mx-auto mb-4" />

              <div className="flex items-baseline justify-between mb-1">
                <h2 className="text-[21px] font-bold text-ciemny">
                  {sentCount > 0 ? "Następny produkt" : "Nowy produkt"}
                </h2>
                {sentCount > 0 && (
                  <span className="text-xs font-semibold text-swieze">
                    Wysłano: {sentCount}
                  </span>
                )}
              </div>
              <p className="text-[13px] text-szary leading-snug mb-4">
                {photos.length
                  ? "Nie widać daty? Dorzuć jej zdjęcie. Resztę Hermes zrobi sam."
                  : "Zrób zdjęcie produktu."}
              </p>

              <div className="grid grid-cols-3 gap-2">
                {photos.map((photo, i) => (
                  <div
                    key={photo.url}
                    className="relative aspect-square rounded-2xl overflow-hidden bg-jasny"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={photo.url}
                      alt={`Zdjęcie ${i + 1}`}
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => removePhoto(i)}
                      className="absolute top-1.5 right-1.5 w-7 h-7 bg-black/60 rounded-full flex items-center justify-center text-white text-xs"
                      aria-label={`Usuń zdjęcie ${i + 1}`}
                    >
                      ✕
                    </button>
                  </div>
                ))}
                {photos.length < MAX_PHOTOS && (
                  <button
                    type="button"
                    onClick={() => cameraInput.current?.click()}
                    className="aspect-square rounded-2xl border-[1.5px] border-dashed border-fiolet bg-jasny flex flex-col items-center justify-center gap-1 text-ciemny text-[11px] font-semibold active:border-solid"
                  >
                    <CameraIcon />
                    {photos.length ? "Jeszcze zdjęcie" : "Zrób zdjęcie"}
                  </button>
                )}
              </div>

              <div className="flex gap-2.5 mt-5">
                {photos.length > 0 ? (
                  <>
                    <button
                      type="button"
                      onClick={() => send(true)}
                      className="flex-1 py-3.5 rounded-[16px] bg-jasny text-ciemny font-semibold text-[15px] active:scale-[0.98] transition-transform"
                    >
                      Wyślij i następny
                    </button>
                    <button
                      type="button"
                      onClick={() => send(false)}
                      className="flex-1 py-3.5 rounded-[16px] bg-fiolet text-white font-bold text-[15px] shadow-[0_8px_20px_rgba(137,112,152,0.35)] active:scale-[0.98] transition-transform"
                    >
                      Wyślij
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={close}
                    className="flex-1 py-3.5 rounded-[16px] bg-fiolet text-white font-bold text-[15px] active:scale-[0.98] transition-transform"
                  >
                    Gotowe
                  </button>
                )}
              </div>

              <div className="flex justify-center gap-5 mt-4 text-[13px] font-semibold text-szary">
                <button
                  type="button"
                  onClick={() => galleryInput.current?.click()}
                  disabled={photos.length >= MAX_PHOTOS}
                  className="hover:text-ciemny disabled:opacity-40"
                >
                  Z galerii
                </button>
                <Link href="/add" className="hover:text-ciemny">
                  Wpisz ręcznie
                </Link>
                {photos.length > 0 && (
                  <button type="button" onClick={close} className="hover:text-po">
                    Anuluj
                  </button>
                )}
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
