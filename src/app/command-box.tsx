"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";

type Snapshot = { name: string; expiration_date: string; quantity: number };

type Change =
  | { type: "update"; id: string; before: Snapshot; after: Snapshot }
  | { type: "delete"; id: string; before: Snapshot }
  | { type: "add"; after: Snapshot };

type Proposal = { reply: string; changes: Change[] };

function formatDate(dateStr: string): string {
  return new Date(dateStr + "T00:00:00").toLocaleDateString("pl-PL", {
    day: "numeric",
    month: "short",
  });
}

function describeUpdate(c: Extract<Change, { type: "update" }>): string {
  const parts: string[] = [];
  if (c.after.name !== c.before.name) parts.push(`nazwa → ${c.after.name}`);
  if (c.after.quantity !== c.before.quantity)
    parts.push(`${c.before.quantity} → ${c.after.quantity} szt.`);
  if (c.after.expiration_date !== c.before.expiration_date)
    parts.push(
      `${formatDate(c.before.expiration_date)} → ${formatDate(c.after.expiration_date)}`
    );
  return parts.join(", ");
}

function SendIcon() {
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
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

async function applyChange(c: Change): Promise<boolean> {
  if (c.type === "delete") {
    const res = await fetch(`/api/products/${c.id}`, { method: "DELETE" });
    return res.ok;
  }
  if (c.type === "update") {
    const patch: Partial<Snapshot> = {};
    if (c.after.name !== c.before.name) patch.name = c.after.name;
    if (c.after.quantity !== c.before.quantity) patch.quantity = c.after.quantity;
    if (c.after.expiration_date !== c.before.expiration_date)
      patch.expiration_date = c.after.expiration_date;
    const res = await fetch(`/api/products/${c.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    // 404 = someone removed it in the meantime; nothing left to change.
    return res.ok || res.status === 404;
  }
  const body = new FormData();
  body.append("name", c.after.name);
  body.append("expiration_date", c.after.expiration_date);
  body.append("quantity", String(c.after.quantity));
  const res = await fetch("/api/products", { method: "POST", body });
  return res.ok;
}

export default function CommandBox({ onApplied }: { onApplied: () => void }) {
  const [text, setText] = useState("");
  const [thinking, setThinking] = useState(false);
  const [applying, setApplying] = useState(false);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [error, setError] = useState("");

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const command = text.trim();
    if (!command || thinking) return;

    setThinking(true);
    setError("");
    setProposal(null);
    try {
      const res = await fetch("/api/command", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: command }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data) {
        setError(data?.error ?? "Hermes nie odpowiedział.");
        return;
      }
      setProposal(data as Proposal);
    } catch {
      setError("Brak połączenia z lodówką.");
    } finally {
      setThinking(false);
    }
  }

  async function apply() {
    if (!proposal) return;
    setApplying(true);
    let failed = 0;
    for (const change of proposal.changes) {
      if (!(await applyChange(change).catch(() => false))) failed++;
    }
    setApplying(false);
    onApplied();
    if (failed) {
      setError(`Nie udało się wprowadzić ${failed} z ${proposal.changes.length} zmian.`);
    } else {
      setText("");
    }
    setProposal(null);
  }

  function dismiss() {
    setProposal(null);
    setError("");
  }

  return (
    <div className="mb-5">
      <form onSubmit={send} className="relative">
        <input
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Powiedz Hermesowi, co zmienić…"
          aria-label="Polecenie dla Hermesa"
          enterKeyHint="send"
          disabled={thinking || applying}
          className="w-full h-12 rounded-full bg-[#1C1D1F] border border-[#2A2A2D] pl-5 pr-12 text-sm text-white placeholder:text-[#555] focus:outline-none focus:border-[#444] disabled:opacity-60"
        />
        <button
          type="submit"
          disabled={!text.trim() || thinking || applying}
          className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-green-500 text-white flex items-center justify-center disabled:bg-[#2A2A2D] disabled:text-[#555] active:scale-95 transition-transform"
          aria-label="Wyślij do Hermesa"
        >
          {thinking ? (
            <span className="w-4 h-4 rounded-full border-2 border-white/30 border-t-white animate-spin" />
          ) : (
            <SendIcon />
          )}
        </button>
      </form>

      {thinking && (
        <p className="text-xs text-[#666] mt-2 ml-5">Hermes myśli…</p>
      )}
      {error && <p className="text-sm text-red-400 mt-2 ml-5">{error}</p>}

      <AnimatePresence>
        {proposal && (
          <motion.div
            className="mt-3 rounded-2xl bg-[#1C1D1F] border border-[#2A2A2D] p-4"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6, transition: { duration: 0.15 } }}
            transition={{ duration: 0.2 }}
          >
            {proposal.reply && (
              <p className="text-sm text-gray-200 leading-snug">{proposal.reply}</p>
            )}

            {proposal.changes.length > 0 && (
              <ul className="mt-3 flex flex-col gap-2">
                {proposal.changes.map((c, i) => (
                  <li key={i} className="flex items-start gap-2.5 text-sm">
                    {c.type === "delete" && (
                      <>
                        <span className="text-red-400 w-4 text-center">−</span>
                        <span className="text-white">
                          Usuń <b className="font-semibold">{c.before.name}</b>
                          <span className="text-[#666]"> ({c.before.quantity} szt.)</span>
                        </span>
                      </>
                    )}
                    {c.type === "update" && (
                      <>
                        <span className="text-amber-400 w-4 text-center">✎</span>
                        <span className="text-white">
                          <b className="font-semibold">{c.before.name}</b>
                          <span className="text-[#888]">: {describeUpdate(c)}</span>
                        </span>
                      </>
                    )}
                    {c.type === "add" && (
                      <>
                        <span className="text-green-400 w-4 text-center">+</span>
                        <span className="text-white">
                          Dodaj <b className="font-semibold">{c.after.name}</b>
                          <span className="text-[#888]">
                            , {formatDate(c.after.expiration_date)}, {c.after.quantity} szt.
                          </span>
                        </span>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}

            <div className="mt-4 flex gap-2">
              {proposal.changes.length > 0 ? (
                <>
                  <button
                    onClick={apply}
                    disabled={applying}
                    className="flex-1 h-10 rounded-full bg-green-500 text-white text-sm font-semibold disabled:opacity-50 active:scale-[0.98] transition-transform"
                  >
                    {applying ? "Zapisywanie…" : "Zastosuj"}
                  </button>
                  <button
                    onClick={dismiss}
                    disabled={applying}
                    className="h-10 px-5 rounded-full bg-[#252628] text-[#aaa] text-sm font-semibold disabled:opacity-50"
                  >
                    Anuluj
                  </button>
                </>
              ) : (
                <button
                  onClick={dismiss}
                  className="h-10 px-5 rounded-full bg-[#252628] text-[#aaa] text-sm font-semibold"
                >
                  OK
                </button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
