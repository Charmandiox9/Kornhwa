"use client";

import { useEffect, useState } from "react";
import { Bookmark, Heart, Plus, RotateCcw, Star } from "lucide-react";
import { useResource } from "@/hooks/useResource";
import { fetchJson } from "@/lib/http";

type OrganizerData = {
  favorite: boolean;
  rating?: number | null;
  lists: { id: string; name: string; included: boolean }[];
};

export function WorkOrganizer({
  workId,
  onRatingChange,
}: {
  workId: string;
  onRatingChange?: () => void;
}) {
  const path = `/api/library/organizer?workId=${encodeURIComponent(workId)}`;
  const { result, loading, failed, errorMessage, reload } =
    useResource<OrganizerData>(path);
  const [favorite, setFavorite] = useState(false);
  const [rating, setRating] = useState<number | null>(null);
  const [lists, setLists] = useState<OrganizerData["lists"]>([]);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (result) {
      setFavorite(result.favorite);
      setRating(result.rating ?? null);
      setLists(result.lists);
    }
  }, [result]);

  async function saveRating(nextScore: number | null) {
    const previous = rating;
    setBusy(true);
    setError("");
    setRating(nextScore);
    try {
      if (nextScore === null) {
        await fetchJson(`/api/library/ratings/${encodeURIComponent(workId)}`, {
          method: "DELETE",
        });
      } else {
        await fetchJson(`/api/library/ratings/${encodeURIComponent(workId)}`, {
          method: "PUT",
          body: JSON.stringify({ score: nextScore }),
        });
      }
      onRatingChange?.();
    } catch (e) {
      setRating(previous);
      setError(
        e instanceof Error ? e.message : "No se pudo guardar tu valoración.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function toggleFavorite() {
    setBusy(true);
    setError("");
    try {
      await fetchJson(`/api/library/favorites/${encodeURIComponent(workId)}`, {
        method: favorite ? "DELETE" : "PUT",
      });
      setFavorite(!favorite);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "No se pudo actualizar el favorito.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function toggleList(list: OrganizerData["lists"][number]) {
    setBusy(true);
    setError("");
    const nextIncluded = !list.included;
    setLists((prev) =>
      prev.map((item) =>
        item.id === list.id ? { ...item, included: nextIncluded } : item,
      ),
    );
    try {
      const url = `/api/library/lists/${encodeURIComponent(list.id)}/works/${encodeURIComponent(workId)}`;
      await fetchJson(url, { method: list.included ? "DELETE" : "PUT" });
    } catch (e) {
      setLists((prev) =>
        prev.map((item) =>
          item.id === list.id ? { ...item, included: list.included } : item,
        ),
      );
      setError(
        e instanceof Error ? e.message : "No se pudo actualizar la lista.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function createList(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const clean = name.trim();
    if (!clean) return;
    setBusy(true);
    setError("");
    try {
      const created = await fetchJson<{ id: string; name: string }>(
        "/api/library/lists",
        { method: "POST", body: JSON.stringify({ name: clean }) },
      );
      setLists((prev) => [...prev, { ...created, included: false }]);
      setName("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo crear la lista.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      aria-label="Organizar obra"
      className="rounded-2xl border border-violet-400/20 bg-[#1b1b22] p-4 text-[#f5f5fa] sm:p-5"
    >
      <h2 className="mb-3 text-base font-semibold">Organiza esta obra</h2>
      <button
        type="button"
        onClick={() => void toggleFavorite()}
        disabled={busy || loading}
        aria-pressed={favorite}
        className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left hover:bg-violet-400/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-300 disabled:opacity-60"
      >
        <Heart
          size={19}
          className={
            favorite ? "fill-violet-300 text-violet-300" : "text-violet-200"
          }
          aria-hidden="true"
        />
        <span>{favorite ? "En favoritos" : "Añadir a favoritos"}</span>
      </button>
      <div className="mt-3 border-t border-white/10 pt-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-medium text-violet-100">
            <Star size={16} aria-hidden="true" />
            Tu valoración{rating ? ` (${rating}/5)` : ""}
          </h3>
          {rating !== null && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void saveRating(null)}
              className="rounded-lg px-2 py-1 text-xs text-white/65 hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-300 disabled:opacity-50"
            >
              Quitar valoración
            </button>
          )}
        </div>
        <div
          className="flex flex-wrap items-center gap-1"
          role="group"
          aria-label="Valorar esta obra de 1 a 5 estrellas"
        >
          {[1, 2, 3, 4, 5].map((score) => {
            const active = rating !== null && score <= rating;
            return (
              <button
                key={score}
                type="button"
                disabled={busy || loading}
                aria-pressed={rating === score}
                aria-label={`Valorar con ${score} ${score === 1 ? "estrella" : "estrellas"}`}
                onClick={() => void saveRating(score)}
                className="flex min-h-11 min-w-11 items-center justify-center rounded-xl hover:bg-violet-400/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-300 disabled:opacity-50"
              >
                <Star
                  size={20}
                  className={
                    active ? "fill-amber-300 text-amber-300" : "text-white/35"
                  }
                  aria-hidden="true"
                />
              </button>
            );
          })}
        </div>
      </div>
      <div className="mt-3 border-t border-white/10 pt-3">
        <h3 className="mb-2 flex items-center gap-2 text-sm font-medium text-violet-100">
          <Bookmark size={16} aria-hidden="true" />
          Mis listas
        </h3>
        {loading ? (
          <p className="py-2 text-sm text-white/60">Cargando listas…</p>
        ) : failed ? (
          <div className="text-sm" role="alert">
            <p>{errorMessage}</p>
            <button
              type="button"
              onClick={reload}
              className="mt-2 inline-flex min-h-10 items-center gap-2 text-violet-200"
            >
              <RotateCcw size={15} />
              Reintentar
            </button>
          </div>
        ) : lists.length === 0 ? (
          <p className="py-2 text-sm text-white/60">
            Todavía no tienes listas.
          </p>
        ) : (
          <ul className="space-y-1">
            {lists.map((list) => (
              <li key={list.id}>
                <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-3 hover:bg-violet-400/10">
                  <input
                    type="checkbox"
                    checked={list.included}
                    disabled={busy}
                    onChange={() => void toggleList(list)}
                    className="size-4 accent-violet-400"
                  />
                  <span className="break-words">{list.name}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
        <form
          onSubmit={(event) => void createList(event)}
          className="mt-3 flex flex-col gap-2 sm:flex-row"
        >
          <label htmlFor={`new-list-${workId}`} className="sr-only">
            Nombre de la nueva lista
          </label>
          <input
            id={`new-list-${workId}`}
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={80}
            placeholder="Nombre de lista"
            className="min-h-11 min-w-0 flex-1 rounded-lg border border-white/15 bg-black/20 px-3 text-sm placeholder:text-white/45 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-300"
          />
          <button
            type="submit"
            disabled={busy || !name.trim()}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-violet-700 px-4 text-sm font-medium hover:bg-violet-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-300 disabled:opacity-50"
          >
            <Plus size={16} />
            Crear lista
          </button>
        </form>
        {error && (
          <p role="alert" className="mt-3 text-sm text-rose-300">
            {error}
          </p>
        )}
      </div>
    </section>
  );
}
