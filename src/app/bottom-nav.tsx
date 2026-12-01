"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

// Bottom tab bar, taken from Maja's "Lodówka" prototype. Only the fridge tab
// does anything yet; the others lead to "Wkrótce" placeholders.
const TABS = [
  { href: "/", icon: "🧊", label: "Lodówka" },
  { href: "/zakupy", icon: "🛒", label: "Zakupy" },
  { href: "/obiad", icon: "🍝", label: "Mój obiad" },
  { href: "/ustawienia", icon: "⚙️", label: "Ustawienia" },
];

export default function BottomNav() {
  const pathname = usePathname();
  // The add form is a full-screen task with its own back button.
  if (pathname.startsWith("/add")) return null;

  return (
    <nav
      className="fixed z-40 bottom-0 inset-x-0 flex gap-1 bg-karta rounded-t-[26px] px-2.5 pt-2 pb-[calc(0.625rem+env(safe-area-inset-bottom))] shadow-[0_-6px_24px_var(--cien)] md:inset-x-auto md:left-1/2 md:-translate-x-1/2 md:bottom-5 md:w-[28rem] md:rounded-[26px] md:pb-2 md:shadow-[0_6px_24px_var(--cien)]"
      aria-label="Nawigacja"
    >
      {TABS.map((tab) => {
        const active = tab.href === "/" ? pathname === "/" : pathname.startsWith(tab.href);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={`flex-1 flex flex-col items-center gap-0.5 py-1.5 rounded-[15px] text-[11px] transition-colors ${
              active
                ? "bg-jasny text-ciemny font-bold"
                : "text-szary hover:text-ciemny"
            }`}
          >
            <span className="text-[21px] leading-none" aria-hidden>
              {tab.icon}
            </span>
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
