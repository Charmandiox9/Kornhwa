"use client";
import { useCallback, useEffect, useState } from "react";
import { History, Search, Trash2 } from "lucide-react";
import { fetchJson } from "@/lib/http";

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
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : "No se pudo quitar la entrada del historial.",
      );
    }
  }

  async function clearAll() {
    try {
      await fetchJson("/api/library/history", { method: "DELETE" });
      setItems([]);
      setHasMore(false);
      setNextOffset(null);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "No se pudo vaciar el historial.",
      );
    }
  }

  return (
    <section
      className="mt-6 rounded-[14px] border border-white/10 bg-[#171620] p-4"
      aria-label="Historial de lectura"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          className="secondary min-h-10"
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
        >
          <History size={16} />
          {open ? "Ocultar historial" : "Historial de lectura"}
        </button>
        {open && items.length > 0 && (
          <button
            type="button"
            className="secondary min-h-10"
            onClick={() => void clearAll()}
          >
            <Trash2 size={15} />
            Vaciar historial
          </button>
        )}
      </div>

      {open && (
        <div className="mt-3 grid gap-3">
          <label className="flex min-h-10 items-center gap-2 rounded-[10px] border border-white/15 bg-[#12111a] px-3 text-[13px]">
            <Search size={15} className="text-[#9e99b0]" />
            <input
              type="search"
              aria-label="Buscar en el historial"
              placeholder="Buscar obra…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="w-full bg-transparent outline-none placeholder:text-[#7f7a92]"
            />
          </label>
          {error && (
            <p className="lib-alert m-0" role="alert">
              {error}
            </p>
          )}
          {loading && items.length === 0 ? (
            <p className="m-0 text-[13px] text-[#b4aec4]">
              Cargando historial…
            </p>
          ) : items.length === 0 ? (
            <p className="m-0 text-[13px] text-[#b4aec4]">
              No hay lecturas registradas en tu historial.
            </p>
          ) : (
            <ul className="m-0 grid list-none gap-2 p-0">
              {items.map((item) => (
                <li
                  key={item.chapterId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-white/10 bg-[#12111a] px-3 py-2 text-[13px]"
                >
                  <a
                    href={`#publicado/${item.chapterId}`}
                    className="min-w-0 flex-1 grid gap-0.5 hover:text-accent"
                  >
                    <strong className="truncate">
                      {item.work.title} · Cap. {item.chapter.number}
                    </strong>
                    <span className="text-[12px] text-[#a7a1b8]">
                      {new Date(item.readAt).toLocaleString("es")}
                    </span>
                  </a>
                  <button
                    type="button"
                    className="secondary min-h-9"
                    aria-label={`Eliminar ${item.work.title} capítulo ${item.chapter.number} del historial`}
                    onClick={() => void removeEntry(item.chapterId)}
                  >
                    <Trash2 size={14} />
                  </button>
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
