"use client";
import { useCallback, useEffect, useState } from "react";
import { History, RotateCcw, Trash2 } from "lucide-react";
import { request } from "./api";
import { sileo } from "sileo";
import { formatPagesCount, stateLabel } from "./presentation";

type RevisionRow = {
  id: string;
  revision: number;
  status: string;
  version: number;
  pageCount: number;
  isCurrent: boolean;
  createdAt: string;
  createdBy: { id: string; name: string } | null;
};

export function RevisionHistory({
  chapterId,
  refreshKey,
  canRestore,
  onRestored,
}: {
  chapterId: string;
  refreshKey: string;
  canRestore: boolean;
  onRestored: () => Promise<void> | void;
}) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<RevisionRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [discardingId, setDiscardingId] = useState<string | null>(null);
  const [compareId, setCompareId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const currentRev = rows.find((r) => r.isCurrent) ?? rows[0] ?? null;

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await request<RevisionRow[]>(
        `/chapters/${encodeURIComponent(chapterId)}/revisions`,
      );
      setRows(data);
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : "No se pudo cargar el historial de versiones.",
      );
    } finally {
      setLoading(false);
    }
  }, [chapterId]);

  useEffect(() => {
    if (!open) return;
    void load();
  }, [open, refreshKey, load]);

  async function restore(revisionId: string, revisionNum: number) {
    setRestoringId(revisionId);
    setError("");
    setNotice("");
    try {
      await request(
        `/chapters/${encodeURIComponent(chapterId)}/revisions/${encodeURIComponent(revisionId)}/restore`,
        { method: "POST" },
      );
      const msg = `Versión v${revisionNum} restaurada como borrador listo para revisar.`;
      setNotice(msg);
      sileo.success({ title: msg });
      await load();
      await onRestored();
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : "No se pudo restaurar la versión seleccionada.";
      setError(msg);
      sileo.error({ title: msg });
    } finally {
      setRestoringId(null);
    }
  }

  async function discard(revisionId: string, revisionNum: number) {
    setDiscardingId(revisionId);
    setError("");
    setNotice("");
    try {
      await request(
        `/chapters/${encodeURIComponent(chapterId)}/revisions/${encodeURIComponent(revisionId)}`,
        { method: "DELETE" },
      );
      const msg = `Borrador v${revisionNum} descartado.`;
      setNotice(msg);
      sileo.info({ title: msg });
      await load();
      await onRestored();
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : "No se pudo descartar el borrador.";
      setError(msg);
      sileo.error({ title: msg });
    } finally {
      setDiscardingId(null);
    }
  }

  return (
    <section
      className="mt-4 rounded-[14px] border border-white/10 bg-[#171620] p-3.5"
      aria-label="Historial de versiones"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          className="pub-secondary min-h-10"
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
        >
          <History size={16} />
          {open ? "Ocultar historial de versiones" : "Historial de versiones"}
        </button>
      </div>
      {open && (
        <div className="mt-3 grid gap-2.5">
          {notice && (
            <p
              className="m-0 rounded-[10px] border border-[#3d6c58] bg-[#1d3128] px-3 py-2 text-[13px] text-[#d7ffea]"
              role="status"
            >
              {notice}
            </p>
          )}
          {error && (
            <p
              className="m-0 rounded-[10px] border border-[#7b3e50] bg-[#3a1f29] px-3 py-2 text-[13px] text-[#ffdce4]"
              role="alert"
            >
              {error}
            </p>
          )}
          {loading ? (
            <p className="m-0 text-[13px] text-[#b4aec4]">
              Cargando versiones…
            </p>
          ) : rows.length === 0 ? (
            <p className="m-0 text-[13px] text-[#b4aec4]">
              No hay revisiones registradas.
            </p>
          ) : (
            <ul className="m-0 grid list-none gap-2 p-0">
              {rows.map((rev) => (
                <li
                  key={rev.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-white/10 bg-[#12111a] px-3 py-2.5 text-[13px]"
                >
                  <div className="min-w-0 grid gap-0.5">
                    <strong className="text-[#f4f1fc]">
                      v{rev.revision} · {stateLabel[rev.status] ?? rev.status}
                      {rev.isCurrent ? " (Publicada)" : ""}
                    </strong>
                    <span className="text-[12px] text-[#a7a1b8]">
                      {formatPagesCount(rev.pageCount)} ·{" "}
                      {new Date(rev.createdAt).toLocaleString("es")}
                      {rev.createdBy ? ` · ${rev.createdBy.name}` : ""}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {!rev.isCurrent && currentRev && (
                      <button
                        type="button"
                        className="pub-secondary min-h-9"
                        aria-expanded={compareId === rev.id}
                        onClick={() =>
                          setCompareId((prev) =>
                            prev === rev.id ? null : rev.id,
                          )
                        }
                      >
                        {compareId === rev.id ? "Ocultar diff" : "Comparar"}
                      </button>
                    )}
                    {!rev.isCurrent &&
                      rows.length > 1 &&
                      ["DRAFT", "READY", "FAILED"].includes(rev.status) && (
                        <button
                          type="button"
                          className="pub-secondary danger min-h-9"
                          disabled={
                            discardingId !== null || restoringId !== null
                          }
                          onClick={() => void discard(rev.id, rev.revision)}
                        >
                          <Trash2 size={14} />
                          {discardingId === rev.id
                            ? "Descartando…"
                            : "Descartar"}
                        </button>
                      )}
                    {canRestore && !rev.isCurrent && rev.pageCount > 0 && (
                      <button
                        type="button"
                        className="pub-secondary min-h-9"
                        disabled={restoringId !== null || discardingId !== null}
                        onClick={() => void restore(rev.id, rev.revision)}
                      >
                        <RotateCcw size={14} />
                        {restoringId === rev.id
                          ? "Restaurando…"
                          : "Restaurar como borrador"}
                      </button>
                    )}
                  </div>
                  {compareId === rev.id && currentRev && (
                    <div className="mt-2 w-full rounded-lg border border-white/10 bg-[#171620] p-2.5 text-xs text-[#cfc9e0]">
                      <p className="m-0 font-semibold text-white">
                        Comparación: v{rev.revision} vs. v{currentRev.revision}{" "}
                        {currentRev.isCurrent ? "(actual)" : "(reciente)"}
                      </p>
                      <p className="mt-1 m-0">
                        Páginas: {rev.pageCount} vs. {currentRev.pageCount} (
                        {rev.pageCount - currentRev.pageCount >= 0 ? "+" : ""}
                        {rev.pageCount - currentRev.pageCount}) · Estado:{" "}
                        {stateLabel[rev.status] ?? rev.status} →{" "}
                        {stateLabel[currentRev.status] ?? currentRev.status}
                      </p>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
