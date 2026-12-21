"use client";
import { useCallback, useEffect, useState } from "react";
import { BookOpen, History, Search, Trash2 } from "lucide-react";
import { WORK_TYPE_LABELS } from "@/features/catalog/labels";
import { fetchJson } from "@/lib/http";
import { sileo } from "sileo";

type HistoryItem = {
  chapterId: string;
  readAt: string;
  chapter: { id: string; number: string; title: string | null };
  work: {
    id: string;
    slug: string;
    title: string;
    type: string;
    coverUrl: string | null;
  };
};

type HistoryResponse = {
  items: HistoryItem[];
  nextOffset: number | null;
  hasMore: boolean;
};

export function HistoryPanel() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (
      typeof window !== "undefined" &&
      window.location.hash === "#historial"
    ) {
      setOpen(true);
    }
  }, []);
  const [q, setQ] = useState("");
  const [items, setItems] = useState<HistoryItem[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (offset = 0, append = false, query = "") => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({
        limit: "20",
        offset: String(offset),
      });
      if (query.trim()) params.set("q", query.trim());
      const res = await fetchJson<HistoryResponse>(
        `/api/library/history?${params.toString()}`,
      );
      setItems((prev) => (append ? [...prev, ...res.items] : res.items));
      setHasMore(res.hasMore);
      setNextOffset(res.nextOffset);
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : "No se pudo cargar tu historial de lectura.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    void load(0, false, q);
  }, [open, q, load]);

  async function removeEntry(chapterId: string) {
    try {
      await fetchJson(`/api/library/history/${encodeURIComponent(chapterId)}`, {
        method: "DELETE",
      });
      setItems((prev) => prev.filter((item) => item.chapterId !== chapterId));
      sileo.success({ title: "Entrada quitada del historial" });
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : "No se pudo quitar la entrada del historial.";
      setError(msg);
      sileo.error({ title: msg });
    }
  }

  async function clearAll() {
    try {
      await fetchJson("/api/library/history", { method: "DELETE" });
      setItems([]);
      setHasMore(false);
      setNextOffset(null);
      sileo.success({ title: "Historial vaciado" });
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : "No se pudo vaciar el historial.";
      setError(msg);
      sileo.error({ title: msg });
    }
  }

  return (
    <section
      id="historial"
      className="mt-8 rounded-[16px] border border-white/10 bg-[#171620] p-5 max-[641px]:p-4"
      aria-label="Historial de lectura"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-[10px] border border-[#57417f] bg-[#261f3a] text-accent">
            <History size={17} aria-hidden="true" />
          </span>
          <div>
            <h2 className="m-0 font-display text-[17px] font-extrabold text-[#f4f1fc]">
              Historial de lectura
            </h2>
            <span className="text-[12px] text-[#9e99b0]">
              Capítulos leídos recientemente en tu cuenta
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {open && items.length > 0 && (
            <button
              type="button"
              className="secondary min-h-10 border-[#7b3e50]/70 text-[#f5c2cf] hover:border-[#b05670] hover:text-[#ffdce4]"
              onClick={() => void clearAll()}
            >
              <Trash2 size={15} />
              Vaciar historial
            </button>
          )}
          <button
            type="button"
            className="secondary min-h-10"
            aria-expanded={open}
            onClick={() => setOpen((prev) => !prev)}
          >
            {open ? "Ocultar" : "Ver historial"}
          </button>
        </div>
      </div>

      {open && (
        <div className="mt-4 grid gap-3">
          <label className="flex min-h-11 items-center gap-2.5 rounded-[11px] border border-white/15 bg-[#111018] px-3.5 text-[14px] transition-colors focus-within:border-accent">
            <Search size={16} className="flex-none text-[#9e99b0]" />
            <input
              type="search"
              aria-label="Buscar en el historial"
              placeholder="Buscar obra en tu historial…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="w-full min-w-0 border-0 bg-transparent text-[#f4f1fc] outline-none placeholder:text-[#7f7a92] focus:outline-none focus-visible:outline-none"
            />
          </label>
          {error && (
            <p className="lib-alert m-0" role="alert">
              {error}
            </p>
          )}
          {loading && items.length === 0 ? (
            <p className="m-0 py-4 text-center text-[13px] text-[#b4aec4]">
              Cargando historial…
            </p>
          ) : items.length === 0 ? (
            <p className="m-0 rounded-[12px] border border-dashed border-white/10 bg-[#12111a] py-6 text-center text-[13px] text-[#b4aec4]">
              No hay lecturas registradas en tu historial.
            </p>
          ) : (
            <ul className="m-0 grid list-none gap-2.5 p-0">
              {items.map((item) => (
                <li
                  key={item.chapterId}
                  className="flex flex-wrap items-center gap-3.5 rounded-[13px] border border-white/10 bg-[#12111a] p-2.5 transition-colors hover:border-white/20"
                >
                  <a
                    href={`/obra/${item.work.id}`}
                    className="h-[68px] w-[48px] flex-none overflow-hidden rounded-[8px] bg-[#1e1d26]"
                  >
                    {item.work.coverUrl ? (
                      <img
                        src={item.work.coverUrl}
                        alt={item.work.title}
                        className="size-full object-cover"
                      />
                    ) : (
                      <span className="flex size-full items-center justify-center text-[#7f7a92]">
                        <BookOpen size={16} />
                      </span>
                    )}
                  </a>
                  <div className="min-w-0 flex-1 grid gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={`/obra/${item.work.id}`}
                        className="truncate font-display text-[15px] font-bold text-[#f4f1fc] hover:text-accent"
                      >
                        {item.work.title}
                      </a>
                      <span className="rounded-[6px] border border-white/10 bg-[#1e1d28] px-2 py-0.5 text-[11px] font-semibold text-[#c5b9df]">
                        {WORK_TYPE_LABELS[item.work.type] ?? item.work.type}
                      </span>
                    </div>
                    <span className="text-[13px] text-[#c7c0d8]">
                      Capítulo {item.chapter.number}
                      {item.chapter.title ? ` · ${item.chapter.title}` : ""}
                    </span>
                    <span className="text-[12px] text-[#908aa3]">
                      Leído el {new Date(item.readAt).toLocaleString("es")}
                    </span>
                  </div>
                  <div className="flex flex-none items-center gap-2 max-[480px]:w-full max-[480px]:justify-end">
                    <a
                      href={`/leer/${item.chapterId}`}
                      className="primary min-h-9 px-3.5 text-[13px]"
                    >
                      <BookOpen size={14} />
                      Leer
                    </a>
                    <button
                      type="button"
                      className="flex size-9 items-center justify-center rounded-[9px] border border-white/15 bg-[#1b1a23] text-[#c5c0d4] hover:border-[#b05670] hover:text-[#ffdce4]"
                      aria-label={`Eliminar ${item.work.title} capítulo ${item.chapter.number} del historial`}
                      title="Quitar del historial"
                      onClick={() => void removeEntry(item.chapterId)}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {hasMore && nextOffset !== null && (
            <button
              type="button"
              className="secondary min-h-10 justify-self-start"
              disabled={loading}
              onClick={() => void load(nextOffset, true, q)}
            >
              Cargar más
            </button>
          )}
        </div>
      )}
    </section>
  );
}
