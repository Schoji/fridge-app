// Placeholder for bottom-bar tabs that don't exist yet (Zakupy, Mój obiad,
// Ustawienia) — same lilac header as the fridge page, then a short note.
export default function ComingSoon({
  icon,
  title,
  text,
}: {
  icon: string;
  title: string;
  text: string;
}) {
  return (
    <div>
      <header className="bg-fiolet text-white rounded-b-[30px] pt-[calc(1.25rem+env(safe-area-inset-top))] pb-6 lg:pt-[calc(2rem+env(safe-area-inset-top))] lg:pb-7">
        <div className="max-w-md sm:max-w-2xl lg:max-w-5xl xl:max-w-6xl mx-auto px-5 sm:px-6 lg:px-8">
          <p className="text-sm text-white/85 leading-none mb-1.5">Moja lodówka</p>
          <h1 className="text-[2.25rem] lg:text-[2.625rem] font-extrabold leading-none tracking-tight">
            {title}
          </h1>
        </div>
      </header>

      <div className="max-w-md mx-auto px-4 pt-16 pb-40 text-center">
        <div className="w-36 h-36 mx-auto mb-7 rounded-[44px] bg-jasny grid place-items-center text-[64px] shadow-[0_18px_40px_rgba(137,112,152,0.22)]">
          {icon}
        </div>
        <p className="text-xl font-bold text-ciemny mb-2">Wkrótce</p>
        <p className="text-szary leading-relaxed">{text}</p>
      </div>
    </div>
  );
}
