"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { motion, AnimatePresence } from "framer-motion";
import CommandBox from "./command-box";
import QuickAdd, { type QuickAddHandle } from "./quick-add";

type Product = {
  id: string;
  name: string | null; // null while Hermes is still reading the photos
  expiration_date: string | null;
  image_url: string | null;
  quantity: number;
  status: "pending" | "ready" | "failed";
  date_estimated: boolean;
};

const PRODUCT_REFRESH_INTERVAL_MS = 5000;
// While a product is being read, refresh often so it fills in quickly.
const PENDING_REFRESH_INTERVAL_MS = 1500;

function daysUntilExpiry(dateStr: string): number {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const expiry = new Date(dateStr + "T00:00:00");
  return Math.round(
    (expiry.getTime() - today.getTime()) / (1000 * 60 * 60 * 24)
  );
}

function StatusBadge({ days }: { days: number }) {
  if (days < 0)
    return (
      <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold bg-po text-white whitespace-nowrap">
        Pilne!
      </span>
    );
  if (days <= 3)
    return (
      <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold bg-konczy text-white whitespace-nowrap">
        Wygasa wkrótce
      </span>
    );
  return (
    <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold bg-swieze text-white whitespace-nowrap">
      Świeży
    </span>
  );
}

function sortProducts(products: Product[]): Product[] {
  return [...products].sort((a, b) => {
    // Products still being read (or failed) first, newest on top of them.
    const aReady = a.status === "ready" ? 1 : 0;
    const bReady = b.status === "ready" ? 1 : 0;
    if (aReady !== bReady) return aReady - bReady;
    const dateCompare = (a.expiration_date ?? "").localeCompare(b.expiration_date ?? "");
    if (dateCompare !== 0) return dateCompare;
    return (a.name ?? "").localeCompare(b.name ?? "", "pl", { sensitivity: "base" });
  });
}

function SearchIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      className="w-4 h-4"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="11" cy="11" r="7" />
      <path d="M21 21l-4.3-4.3" />
    </svg>
  );
}

function ClearIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      className="w-4 h-4"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M18 6L6 18M6 6l12 12" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      className="w-4 h-4"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <polyline points="3 6 5 6 21 6" />
      <path d="M19 6l-1 14H6L5 6" />
      <path d="M10 11v6M14 11v6" />
      <path d="M9 6V4h6v2" />
    </svg>
  );
}

function NoImageIcon() {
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
      <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
      <line x1="3" y1="3" x2="21" y2="21" />
    </svg>
  );
}

export default function HomePage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [imageModal, setImageModal] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const quickAdd = useRef<QuickAddHandle>(null);
  const hasPending = products.some((p) => p.status === "pending");
  const stats = useMemo(() => {
    const ready = products.filter((p) => p.status === "ready");
    const expiring = ready.filter(
      (p) => daysUntilExpiry(p.expiration_date!) <= 3
    ).length;
    return { total: products.length, expiring, fresh: ready.length - expiring };
  }, [products]);

  const visibleProducts = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLocaleLowerCase("pl-PL");
    if (!normalizedQuery) return products;
    return products.filter((product) =>
      (product.name ?? "").toLocaleLowerCase("pl-PL").includes(normalizedQuery)
    );
  }, [products, searchQuery]);

  const loadProducts = useCallback(async () => {
    try {
      const res = await fetch("/api/products", { cache: "no-store" });
      if (res.ok) setProducts(sortProducts(await res.json()));
    } catch {
      // keep the last known list; next refresh will retry
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadProducts();

    function refreshVisibleList() {
      if (document.visibilityState === "visible") {
        void loadProducts();
      }
    }

    window.addEventListener("focus", refreshVisibleList);
    document.addEventListener("visibilitychange", refreshVisibleList);
    const refreshInterval = window.setInterval(
      refreshVisibleList,
      hasPending ? PENDING_REFRESH_INTERVAL_MS : PRODUCT_REFRESH_INTERVAL_MS
    );

    return () => {
      window.removeEventListener("focus", refreshVisibleList);
      document.removeEventListener("visibilitychange", refreshVisibleList);
      window.clearInterval(refreshInterval);
    };
  }, [loadProducts, hasPending]);

  async function retryProduct(product: Product) {
    setProducts((prev) =>
      prev.map((p) => (p.id === product.id ? { ...p, status: "pending" } : p))
    );
    await fetch(`/api/products/${product.id}/retry`, { method: "POST" });
    void loadProducts();
  }

  async function removeProduct(product: Product) {
    setDeleting(product.id);
    await fetch(`/api/products/${product.id}`, { method: "DELETE" });
    setProducts((prev) => prev.filter((p) => p.id !== product.id));
    setDeleting(null);
  }

  async function handleDelete(product: Product) {
    if (!confirm(product.name ? `Usunąć "${product.name}"?` : "Usunąć ten produkt?")) return;
    await removeProduct(product);
  }

  async function setQuantity(id: string, quantity: number) {
    await fetch(`/api/products/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ quantity }),
    });
  }

  async function handleIncrement(product: Product) {
    const nextQuantity = product.quantity + 1;
    setProducts((prev) =>
      prev.map((p) =>
        p.id === product.id ? { ...p, quantity: nextQuantity } : p
      )
    );
    await setQuantity(product.id, nextQuantity);
  }

  async function handleDecrement(product: Product) {
    if (product.quantity <= 1) {
      if (!confirm(`To była ostatnia sztuka. Usunąć "${product.name}"?`)) return;
      await removeProduct(product);
      return;
    }

    const nextQuantity = product.quantity - 1;
    setProducts((prev) =>
      prev.map((p) =>
        p.id === product.id ? { ...p, quantity: nextQuantity } : p
      )
    );
    await setQuantity(product.id, nextQuantity);
  }

  if (loading) {
    return (
      <div className="min-h-[60dvh] flex items-center justify-center">
        <span className="text-szary text-sm">Ładowanie...</span>
      </div>
    );
  }

  return (
    <div>
      {/* Lilac header band with the stats */}
      <header className="bg-fiolet text-white rounded-b-[30px] pt-[calc(1.25rem+env(safe-area-inset-top))] pb-5 lg:pt-[calc(2rem+env(safe-area-inset-top))] lg:pb-7">
      <div className="max-w-md sm:max-w-2xl lg:max-w-5xl xl:max-w-6xl mx-auto px-5 sm:px-6 lg:px-8">
        {/* Header */}
        <motion.div
          className="flex items-end justify-between gap-4 mb-5"
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: "easeOut" }}
        >
          <div>
            <p className="text-sm text-white/85 leading-none mb-1.5">Moja</p>
            <h1 className="text-[2.25rem] lg:text-[2.625rem] font-extrabold leading-none tracking-tight text-white">
              Lodówka
            </h1>
          </div>
          <button
            type="button"
            onClick={() => quickAdd.current?.openGallery()}
            className="hidden md:inline-flex items-center gap-2 h-11 px-5 rounded-full bg-white text-fab text-sm font-semibold hover:bg-white/90 active:scale-95 transition"
          >
            <span className="text-lg leading-none">+</span>
            Dodaj produkt
          </button>
        </motion.div>

        {/* Stats */}
        <div className="grid grid-cols-3 gap-2 lg:gap-3">
          {[
            { value: stats.total, label: "Produkty" },
            { value: stats.expiring, label: "Wygasające" },
            { value: stats.fresh, label: "Świeże" },
          ].map((stat, i) => (
            <motion.div
              key={stat.label}
              className="bg-white/[0.16] rounded-[15px] px-3 py-2.5 lg:px-4 lg:py-3"
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, delay: 0.08 + i * 0.07, ease: "easeOut" }}
            >
              <p className="text-2xl lg:text-3xl font-bold text-white leading-tight">{stat.value}</p>
              <p className="text-[11px] lg:text-xs text-white/90">{stat.label}</p>
            </motion.div>
          ))}
        </div>
      </div>
      </header>

      <div className="max-w-md sm:max-w-2xl lg:max-w-5xl xl:max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-5 lg:pt-7 pb-44 md:pb-32">

        {/* Search + Hermes command: stacked on phones, side by side on wide screens */}
        <div className="grid gap-5 lg:grid-cols-2 lg:gap-4 items-start mb-5">
        <motion.div
          className="relative"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.3, delay: 0.28 }}
        >
          <div className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-szary">
            <SearchIcon />
          </div>
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Szukaj produktu"
            aria-label="Szukaj produktu"
            className="w-full h-12 rounded-full bg-karta border-[1.5px] border-ramka pl-11 pr-11 text-sm text-tekst placeholder:text-szary focus:outline-none focus:border-fiolet shadow-karta"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="absolute right-3 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-szary hover:text-tekst active:text-tekst"
              aria-label="Wyczyść wyszukiwanie"
            >
              <ClearIcon />
            </button>
          )}
        </motion.div>

        {/* Free-text command for Hermes */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.3, delay: 0.3 }}
        >
          <CommandBox onApplied={() => void loadProducts()} />
        </motion.div>
        </div>

        {/* Section label */}
        {products.length > 0 && (
          <motion.p
            className="text-[15px] font-bold text-tekst mb-3 ml-1"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.3, delay: 0.32 }}
          >
            Wszystkie produkty
          </motion.p>
        )}

        {/* Product grid */}
        {products.length === 0 ? (
          <p className="text-center text-szary text-sm py-20">
            Brak produktów. Dotknij +, zrób zdjęcie i gotowe.
          </p>
        ) : visibleProducts.length === 0 ? (
          <p className="text-center text-szary text-sm py-20">
            Nie znaleziono produktów.
          </p>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 lg:gap-4">
            <AnimatePresence>
            {visibleProducts.map((product, index) => {
              const ready = product.status === "ready";
              const days = ready ? daysUntilExpiry(product.expiration_date!) : 0;
              const formattedDate = ready
                ? new Date(product.expiration_date + "T00:00:00").toLocaleDateString("pl-PL", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  })
                : "";

              return (
                <motion.div
                  key={product.id}
                  className="bg-karta rounded-[20px] overflow-hidden shadow-karta"
                  initial={{ opacity: 0, scale: 0.94 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.9, transition: { duration: 0.15 } }}
                  transition={{ duration: 0.28, delay: Math.min(index * 0.05, 0.25), ease: "easeOut" }}
                >
                  <div className="relative">
                  {product.image_url ? (
                    <button
                      onClick={() => setImageModal(product.image_url!)}
                      className="block w-full cursor-zoom-in"
                      aria-label="Zobacz zdjęcie"
                    >
                      <Image
                        src={product.image_url}
                        alt={product.name ?? "Zdjęcie produktu"}
                        width={400}
                        height={400}
                        className="w-full aspect-square object-cover"
                      />
                    </button>
                  ) : (
                    <div className="w-full aspect-square bg-jasny flex flex-col items-center justify-center gap-1.5 text-szary">
                      <NoImageIcon />
                      <span className="text-xs text-szary">Brak zdjęcia</span>
                    </div>
                  )}
                  {product.status === "pending" && (
                    <div className="absolute inset-0 bg-black/45 flex flex-col items-center justify-center gap-2 text-white pointer-events-none">
                      <span className="w-6 h-6 rounded-full border-2 border-white/30 border-t-white animate-spin" />
                      <span className="text-xs font-semibold">Hermes czyta…</span>
                    </div>
                  )}
                  {product.status === "failed" && (
                    <div className="absolute inset-0 bg-black/45 flex items-center justify-center text-white text-xs font-semibold pointer-events-none">
                      Nie udało się odczytać
                    </div>
                  )}
                  </div>
                  {!ready ? (
                    <div className="p-3 pt-2.5">
                      {product.status === "pending" ? (
                        <>
                          <div className="h-3.5 w-4/5 rounded-full bg-jasny animate-pulse mb-2" />
                          <div className="h-2.5 w-1/2 rounded-full bg-jasny animate-pulse mb-3" />
                        </>
                      ) : (
                        <p className="text-[12px] text-szary leading-snug mb-2.5">
                          Hermes nie dał rady — ponów albo zrób lepsze zdjęcie.
                        </p>
                      )}
                      <div className="flex items-center justify-between gap-1">
                        {product.status === "failed" ? (
                          <button
                            onClick={() => retryProduct(product)}
                            className="px-3 py-1 rounded-full bg-fiolet text-white text-[11px] font-semibold"
                          >
                            Ponów
                          </button>
                        ) : (
                          <span className="text-[11px] text-szary">Za chwilę…</span>
                        )}
                        <button
                          onClick={() => handleDelete(product)}
                          disabled={deleting === product.id}
                          className="p-1 text-szary hover:text-po active:text-po disabled:opacity-30 flex-shrink-0"
                          aria-label="Usuń"
                        >
                          <TrashIcon />
                        </button>
                      </div>
                    </div>
                  ) : (
                  <div className="p-3 pt-2.5">
                    <p className="font-semibold text-tekst text-[13px] leading-snug mb-0.5 line-clamp-2">
                      {product.name}
                    </p>
                    <p className="text-[11px] text-szary mb-2.5">
                      {product.date_estimated ? (
                        <span title="Daty nie było widać — Hermes przyjął typowy termin">
                          ≈ {formattedDate} · szacowana
                        </span>
                      ) : (
                        formattedDate
                      )}
                    </p>
                    <div className="flex items-center justify-between gap-1">
                      <StatusBadge days={days} />
                      <button
                        onClick={() => handleDelete(product)}
                        disabled={deleting === product.id}
                        className="p-1 text-szary hover:text-po active:text-po disabled:opacity-30 flex-shrink-0"
                        aria-label="Usuń"
                      >
                        <TrashIcon />
                      </button>
                    </div>
                    <div className="mt-2.5 flex items-center justify-between gap-1 rounded-full bg-jasny px-1.5 py-1">
                      <button
                        onClick={() => handleDecrement(product)}
                        disabled={deleting === product.id}
                        className="w-8 h-8 rounded-full flex items-center justify-center text-lg font-semibold text-ciemny hover:bg-ramka active:bg-ramka disabled:opacity-30"
                        aria-label="Odejmij sztukę"
                      >
                        −
                      </button>
                      <span className="text-sm font-semibold text-ciemny tabular-nums">
                        {product.quantity} szt.
                      </span>
                      <button
                        onClick={() => handleIncrement(product)}
                        disabled={deleting === product.id}
                        className="w-8 h-8 rounded-full flex items-center justify-center text-lg font-semibold text-ciemny hover:bg-ramka active:bg-ramka disabled:opacity-30"
                        aria-label="Dodaj sztukę"
                      >
                        +
                      </button>
                    </div>
                  </div>
                  )}
                </motion.div>
              );
            })}
            </AnimatePresence>
          </div>
        )}
      </div>

      {/* FAB */}
      <motion.div
        className="fixed z-40 bottom-[calc(6rem+env(safe-area-inset-bottom))] right-5 md:hidden"
        initial={{ scale: 0, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: "spring", stiffness: 260, damping: 20, delay: 0.4 }}
      >
      <button
        type="button"
        onClick={() => quickAdd.current?.openCamera()}
        className="w-[60px] h-[60px] bg-fab rounded-[20px] flex items-center justify-center shadow-[0_10px_24px_rgba(95,75,110,0.45)] active:scale-95 transition-transform"
        aria-label="Dodaj produkt"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          className="w-6 h-6 text-white"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M12 5v14M5 12h14" />
        </svg>
      </button>
      </motion.div>

      <QuickAdd ref={quickAdd} onUploaded={() => void loadProducts()} />

      {/* Image modal */}
      {imageModal && (
        <div
          className="fixed inset-0 bg-[rgba(30,20,40,0.75)] flex items-center justify-center z-50 p-6"
          onClick={() => setImageModal(null)}
        >
          <Image
            src={imageModal}
            alt="Zdjęcie produktu"
            width={600}
            height={600}
            className="max-w-full max-h-[80vh] rounded-2xl object-contain"
          />
        </div>
      )}
    </div>
  );
}
