"use client";

import { useCallback, useEffect, useState } from "react";
import { BookOpen, Plus, Pencil, Trash2, X } from "lucide-react";
import { WORK_TYPE_LABELS } from "@/features/catalog/labels";
import { fetchJson } from "@/lib/http";

type Work = {
  id: string;
  title: string;
  coverUrl: string | null;
  type: string;
};
type List = { id: string; name: string; count: number };
type Page = { items: Work[]; total: number };
const PAGE_SIZE = 24;

export function PersonalLists({ mode }: { mode: "favorites" | "lists" }) {
  const [lists, setLists] = useState<List[]>([]);
  const [selected, setSelected] = useState("");
  const [items, setItems] = useState<Work[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [name, setName] = useState("");
  const [editing, setEditing] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const path =
    mode === "favorites"
      ? "/api/library/favorites"
      : `/api/library/lists/${encodeURIComponent(selected)}/works`;

  const loadLists = useCallback(async () => {
    try {
      const data = await fetchJson<List[]>("/api/library/lists");
      setLists(data);
      setSelected((current) =>
        data.some((list) => list.id === current)
          ? current
          : (data[0]?.id ?? ""),
      );
      if (data.length === 0) {
        setItems([]);
        setTotal(0);
        setOffset(0);
        setLoading(false);
      }
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "No se pudieron cargar tus listas.",
      );
      setLoading(false);
    }
  }, []);

  const load = useCallback(
    async (next = 0) => {
      if (mode === "lists" && !selected) {
        setLoading(false);
        return;
      }
      setLoading(true);
      setError("");
      try {
        const data = await fetchJson<Page>(
          `${path}?limit=${PAGE_SIZE}&offset=${next}`,
        );
        setItems(data.items);
        setTotal(data.total);
        setOffset(next);
      } catch (e) {
        setError(
          e instanceof Error ? e.message : "No se pudieron cargar las obras.",
        );
      } finally {
        setLoading(false);
      }
    },
    [mode, path, selected],
  );

  useEffect(() => {
    if (mode === "lists") void loadLists();
  }, [mode, loadLists]);
  useEffect(() => {
    void load();
  }, [load]);

  async function saveList(event: React.FormEvent) {
    event.preventDefault();
    const value = name.trim();
    if (!value) return;
    setBusy(true);
    setError("");
    try {
      if (editing)
        await fetchJson(`/api/library/lists/${encodeURIComponent(editing)}`, {
          method: "PATCH",
          body: JSON.stringify({ name: value }),
        });
      else {
        const created = await fetchJson<{ id: string; name: string }>(
          "/api/library/lists",
          { method: "POST", body: JSON.stringify({ name: value }) },
        );
        setSelected(created.id);
      }
      setName("");
      setEditing("");
      await loadLists();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar la lista.");
    } finally {
      setBusy(false);
    }
  }
  async function deleteList(list: List) {
    if (!window.confirm(`¿Eliminar la lista «${list.name}»?`)) return;
    setBusy(true);
    setError("");
    try {
      await fetchJson(`/api/library/lists/${encodeURIComponent(list.id)}`, {
        method: "DELETE",
      });
      setSelected("");
      await loadLists();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "No se pudo eliminar la lista.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function removeWork(work: Work) {
    if (!window.confirm(`¿Quitar «${work.title}»?`)) return;
    setBusy(true);
    setError("");
    try {
      const endpoint =
        mode === "favorites"
          ? `/api/library/favorites/${encodeURIComponent(work.id)}`
          : `/api/library/lists/${encodeURIComponent(selected)}/works/${encodeURIComponent(work.id)}`;
      await fetchJson(endpoint, { method: "DELETE" });
      await load(offset);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo quitar la obra.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="mt-6 rounded-2xl border border-white/10 bg-[#171620] p-4 sm:p-5"
      aria-label={mode === "favorites" ? "Favoritos" : "Listas personales"}
    >
      <h2 className="font-display text-lg font-extrabold text-[#f4f1fc]">
        {mode === "favorites" ? "Favoritos" : "Mis listas"}
      </h2>
      {mode === "lists" && (
        <>
          <div
            className="my-3 flex flex-wrap gap-2"
            role="group"
            aria-label="Listas"
          >
            {lists.map((list) => (
              <span
                key={list.id}
                className="flex items-center gap-1 rounded-lg border border-white/10 bg-[#12111a] px-2"
              >
                <button
                  type="button"
                  className="min-h-11 px-2 text-sm text-[#e9e1fa]"
                  aria-pressed={selected === list.id}
                  onClick={() => setSelected(list.id)}
                >
                  {list.name} ({list.count})
                </button>
                <button
                  type="button"
                  className="min-h-11 px-2 text-accent"
                  aria-label={`Editar ${list.name}`}
                  disabled={busy}
                  onClick={() => {
                    setEditing(list.id);
                    setName(list.name);
                  }}
                >
                  <Pencil size={15} />
                </button>
                <button
                  type="button"
                  className="min-h-11 px-2 text-rose-300"
                  aria-label={`Eliminar ${list.name}`}
                  disabled={busy}
                  onClick={() => void deleteList(list)}
                >
                  <Trash2 size={15} />
                </button>
              </span>
            ))}
          </div>
          <form className="mb-4 flex flex-wrap gap-2" onSubmit={saveList}>
            <label className="sr-only" htmlFor="personal-list-name">
              Nombre de la lista
            </label>
            <input
              id="personal-list-name"
              maxLength={80}
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nombre de lista"
              className="min-h-11 min-w-0 flex-1 rounded-lg border border-white/15 bg-[#111018] px-3 text-white"
            />
            <button className="secondary min-h-11" disabled={busy}>
              {editing ? <Pencil size={15} /> : <Plus size={15} />}{" "}
              {editing ? "Guardar" : "Crear lista"}
            </button>
            {editing && (
              <button
                type="button"
                className="secondary min-h-11"
                aria-label="Cancelar edición"
                onClick={() => {
                  setEditing("");
                  setName("");
                }}
              >
                <X size={15} />
              </button>
            )}
          </form>
        </>
      )}
      {error && (
        <p className="lib-alert" role="alert">
          {error}{" "}
          <button
            type="button"
            onClick={() => void (mode === "lists" ? loadLists() : load(offset))}
          >
            Reintentar
          </button>
        </p>
      )}
      {loading ? (
        <p className="py-6 text-center text-[#b4aec4]" role="status">
          Cargando obras…
        </p>
      ) : items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-white/10 py-7 text-center text-[#b4aec4]">
          {mode === "favorites"
            ? "Aún no tienes obras favoritas."
            : "Esta lista todavía no tiene obras."}
        </p>
      ) : (
        <>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
            {items.map((work) => (
              <li
                key={work.id}
                className="min-w-0 rounded-xl border border-white/10 bg-[#12111a] p-2"
              >
                <a
                  href={`/obra/${encodeURIComponent(work.id)}`}
                  className="block"
                >
                  <div className="aspect-[2/3] overflow-hidden rounded-lg bg-[#1e1d26]">
                    {work.coverUrl ? (
                      <img
                        src={work.coverUrl}
                        alt={work.title}
                        loading="lazy"
                        className="size-full object-cover"
                      />
                    ) : (
                      <span className="flex size-full items-center justify-center text-[#9e99b0]">
                        <BookOpen aria-hidden="true" />
                      </span>
                    )}
                  </div>
                  <span className="mt-2 block truncate font-semibold text-[#f4f1fc]">
                    {work.title}
                  </span>
                  <span className="text-xs text-[#b8b3c6]">
                    {WORK_TYPE_LABELS[work.type] ?? work.type}
                  </span>
                </a>
                <button
                  type="button"
                  className="secondary mt-2 min-h-11 w-full justify-center"
                  disabled={busy}
                  onClick={() => void removeWork(work)}
                >
                  Quitar
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex items-center justify-between gap-2">
            <span className="text-sm text-[#b8b3c6]">
              {offset + 1}–{Math.min(offset + items.length, total)} de {total}
            </span>
            <div className="flex gap-2">
              <button
                className="secondary min-h-11"
                disabled={busy || offset === 0}
                onClick={() => void load(Math.max(0, offset - PAGE_SIZE))}
              >
                Anterior
              </button>
              <button
                className="secondary min-h-11"
                disabled={busy || offset + PAGE_SIZE >= total}
                onClick={() => void load(offset + PAGE_SIZE)}
              >
                Siguiente
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
