"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { motion, AnimatePresence } from "framer-motion";
import CommandBox from "./command-box";

type Product = {
  id: string;
  name: string;
  expiration_date: string;
  image_url: string | null;
  quantity: number;
};

const PRODUCT_REFRESH_INTERVAL_MS = 5000;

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
      <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold bg-red-950 text-red-400 whitespace-nowrap">
        Pilne!
      </span>
    );
  if (days <= 3)
    return (
      <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#3D2C00] text-amber-400 whitespace-nowrap">
        Wygasa wkrótce
      </span>
    );
  return (
    <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#052E16] text-green-400 whitespace-nowrap">
      Świeży
    </span>
  );
}

function sortProducts(products: Product[]): Product[] {
  return [...products].sort((a, b) => {
    const dateCompare = a.expiration_date.localeCompare(b.expiration_date);
    if (dateCompare !== 0) return dateCompare;
    return a.name.localeCompare(b.name, "pl", { sensitivity: "base" });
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
      className="w-8 h-8 text-[#555]"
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
  const stats = useMemo(() => {
    const expiring = products.filter(
      (p) => daysUntilExpiry(p.expiration_date) <= 3
    ).length;
    const fresh = products.filter(
      (p) => daysUntilExpiry(p.expiration_date) > 3
    ).length;
    return { total: products.length, expiring, fresh };
  }, [products]);

  const visibleProducts = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLocaleLowerCase("pl-PL");
    if (!normalizedQuery) return products;
    return products.filter((product) =>
      product.name.toLocaleLowerCase("pl-PL").includes(normalizedQuery)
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
      PRODUCT_REFRESH_INTERVAL_MS
    );

    return () => {
      window.removeEventListener("focus", refreshVisibleList);
      document.removeEventListener("visibilitychange", refreshVisibleList);
      window.clearInterval(refreshInterval);
    };
  }, [loadProducts]);

  async function removeProduct(product: Product) {
    setDeleting(product.id);
    await fetch(`/api/products/${product.id}`, { method: "DELETE" });
    setProducts((prev) => prev.filter((p) => p.id !== product.id));
    setDeleting(null);
  }

  async function handleDelete(product: Product) {
    if (!confirm(`Usunąć "${product.name}"?`)) return;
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
        <span className="text-[#555] text-sm">Ładowanie...</span>
      </div>
    );
  }

  return (
    <div>
      <div className="max-w-md sm:max-w-2xl lg:max-w-5xl xl:max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-14 lg:pt-12 pb-32 md:pb-16">
        {/* Header */}
        <motion.div
          className="flex items-end justify-between gap-4 mb-6"
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: "easeOut" }}
        >
          <div>
            <p className="text-sm text-[#666] leading-none mb-1">Moja</p>
            <h1 className="text-[2.625rem] font-extrabold leading-none tracking-tight text-white">
              Lodówka
            </h1>
          </div>
          <Link
            href="/add"
            className="hidden md:inline-flex items-center gap-2 h-11 px-5 rounded-full bg-green-500 text-white text-sm font-semibold hover:bg-green-400 active:scale-95 transition"
          >
            <span className="text-lg leading-none">+</span>
            Dodaj produkt
          </Link>
        </motion.div>

        {/* Stats */}
        <div className="grid grid-cols-3 gap-3 lg:gap-4 mb-5">
          {[
            { bg: "bg-[#252628]", value: stats.total, label: "Produkty", valueClass: "text-white", labelClass: "text-[#666]" },
            { bg: "bg-[#2D2600]", value: stats.expiring, label: "Wygasające", valueClass: "text-amber-400", labelClass: "text-amber-600" },
            { bg: "bg-[#0A2218]", value: stats.fresh, label: "Świeże", valueClass: "text-green-400", labelClass: "text-green-700" },
          ].map((stat, i) => (
            <motion.div
              key={stat.label}
              className={`${stat.bg} rounded-2xl p-4 lg:p-5`}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, delay: 0.08 + i * 0.07, ease: "easeOut" }}
            >
              <p className={`text-3xl font-bold ${stat.valueClass}`}>{stat.value}</p>
              <p className={`text-xs mt-1 ${stat.labelClass}`}>{stat.label}</p>
            </motion.div>
          ))}
        </div>

        {/* Search + Hermes command: stacked on phones, side by side on wide screens */}
        <div className="grid gap-5 lg:grid-cols-2 lg:gap-4 items-start mb-5">
        <motion.div
          className="relative"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.3, delay: 0.28 }}
        >
          <div className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[#555]">
            <SearchIcon />
          </div>
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Szukaj produktu"
            aria-label="Szukaj produktu"
            className="w-full h-12 rounded-full bg-[#252628] pl-11 pr-11 text-sm text-white placeholder:text-[#555] focus:outline-none border-0"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="absolute right-3 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-[#555] active:text-gray-300"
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
            className="text-[11px] font-semibold text-[#555] tracking-[0.12em] uppercase mb-4"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.3, delay: 0.32 }}
          >
            Wszystkie produkty
          </motion.p>
        )}

        {/* Product grid */}
        {products.length === 0 ? (
          <p className="text-center text-[#555] text-sm py-20">
            Brak produktów. Dotknij +, aby dodać pierwszy.
          </p>
        ) : visibleProducts.length === 0 ? (
          <p className="text-center text-[#555] text-sm py-20">
            Nie znaleziono produktów.
          </p>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 lg:gap-4">
            <AnimatePresence>
            {visibleProducts.map((product, index) => {
              const days = daysUntilExpiry(product.expiration_date);
              const formattedDate = new Date(
                product.expiration_date + "T00:00:00"
              ).toLocaleDateString("pl-PL", {
                day: "numeric",
                month: "short",
                year: "numeric",
              });

              return (
                <motion.div
                  key={product.id}
                  className="bg-[#1C1D1F] rounded-2xl overflow-hidden"
                  initial={{ opacity: 0, scale: 0.94 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.9, transition: { duration: 0.15 } }}
                  transition={{ duration: 0.28, delay: Math.min(index * 0.05, 0.25), ease: "easeOut" }}
                >
                  {product.image_url ? (
                    <button
                      onClick={() => setImageModal(product.image_url!)}
                      className="block w-full cursor-zoom-in"
                      aria-label="Zobacz zdjęcie"
                    >
                      <Image
                        src={product.image_url}
                        alt={product.name}
                        width={400}
                        height={400}
                        className="w-full aspect-square object-cover"
                      />
                    </button>
                  ) : (
                    <div className="w-full aspect-square bg-[#252628] flex flex-col items-center justify-center gap-1.5">
                      <NoImageIcon />
                      <span className="text-xs text-[#555]">Brak zdjęcia</span>
                    </div>
                  )}
                  <div className="p-3 pt-2.5">
                    <p className="font-semibold text-white text-[13px] leading-snug mb-0.5 line-clamp-2">
                      {product.name}
                    </p>
                    <p className="text-[11px] text-[#666] mb-2.5">
                      {formattedDate}
                    </p>
                    <div className="flex items-center justify-between gap-1">
                      <StatusBadge days={days} />
                      <button
                        onClick={() => handleDelete(product)}
                        disabled={deleting === product.id}
                        className="p-1 text-[#555] hover:text-red-400 active:text-red-400 disabled:opacity-30 flex-shrink-0"
                        aria-label="Usuń"
                      >
                        <TrashIcon />
                      </button>
                    </div>
                    <div className="mt-2.5 flex items-center justify-between gap-1 rounded-full bg-[#252628] px-1.5 py-1">
                      <button
                        onClick={() => handleDecrement(product)}
                        disabled={deleting === product.id}
                        className="w-8 h-8 rounded-full flex items-center justify-center text-lg font-semibold text-white hover:bg-[#333] active:bg-[#333] disabled:opacity-30"
                        aria-label="Odejmij sztukę"
                      >
                        −
                      </button>
                      <span className="text-sm font-semibold text-white tabular-nums">
                        {product.quantity} szt.
                      </span>
                      <button
                        onClick={() => handleIncrement(product)}
                        disabled={deleting === product.id}
                        className="w-8 h-8 rounded-full flex items-center justify-center text-lg font-semibold text-green-400 hover:bg-[#333] active:bg-[#333] disabled:opacity-30"
                        aria-label="Dodaj sztukę"
                      >
                        +
                      </button>
                    </div>
                  </div>
                </motion.div>
              );
            })}
            </AnimatePresence>
          </div>
        )}
      </div>

      {/* FAB */}
      <motion.div
        className="fixed bottom-8 right-6 md:hidden"
        initial={{ scale: 0, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: "spring", stiffness: 260, damping: 20, delay: 0.4 }}
      >
      <Link
        href="/add"
        className="w-14 h-14 bg-green-500 rounded-full flex items-center justify-center shadow-lg active:scale-95 transition-transform"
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
      </Link>
      </motion.div>

      {/* Image modal */}
      {imageModal && (
        <div
          className="fixed inset-0 bg-black/85 flex items-center justify-center z-50 p-6"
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
