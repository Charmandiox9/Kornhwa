"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Check, LoaderCircle, RefreshCw, X } from "lucide-react";
import { request } from "./api";

type CompareLocalPage = {
  id: string;
  position: number;
  width: number;
  height: number;
  bytes: number;
  originalName: string | null;
  previewUrl: string;
};

type CompareRemotePage = {
  position: number;
  url: string;
  proxyUrl: string;
};

type CompareResult = {
  chapterId: string;
  chapterNumber: string;
  sourceId: string;
  chapterSlug: string;
  localCount: number;
  remoteCount: number;
  hasCountDifference: boolean;
  localPages: CompareLocalPage[];
  remotePages: CompareRemotePage[];
};

export function ChapterUpdateCompareModal({
  chapterId,
  chapterNumber,
  onClose,
  onUpdated,
}: {
  chapterId: string;
  chapterNumber: string;
  onClose: () => void;
  onUpdated: () => Promise<void>;
}) {
  const [loading, setLoading] = useState(true);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState("");
  const [data, setData] = useState<CompareResult | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    request<CompareResult>(
      `/imports/manhwaweb/chapters/${encodeURIComponent(chapterId)}/compare`,
    )
      .then((res) => {
        if (active) setData(res);
      })
      .catch((e: unknown) => {
        if (active) {
          setError(
            e instanceof Error
              ? e.message
              : "No se pudo comparar este capítulo con ManhwaWeb.",
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [chapterId]);

  async function applyRemote() {
    setApplying(true);
    setError("");
    try {
      await request(
        `/imports/manhwaweb/chapters/${encodeURIComponent(chapterId)}/apply-update`,
        { method: "POST" },
      );
      await onUpdated();
      onClose();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "No se pudo aplicar la actualización desde ManhwaWeb.",
      );
    } finally {
      setApplying(false);
    }
  }

  const maxPages = data ? Math.max(data.localCount, data.remoteCount) : 0;

  return (
    <div
      className="pub-modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !applying) onClose();
      }}
    >
      <section
        className="pub-modal pub-modal-errors flex max-h-[86vh] w-[min(96vw,1080px)] flex-col overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-labelledby="compare-chapter-title"
      >
        <div className="pub-modal-head flex shrink-0 items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="compare-chapter-title">
              Comparar Cap. {chapterNumber} con ManhwaWeb
            </h2>
            {data ? (
              <p>
                Local: {data.localCount} pág. · ManhwaWeb: {data.remoteCount}{" "}
                pág.
                {data.hasCountDifference
                  ? " — Hay diferencia en la cantidad de páginas."
                  : " — Misma cantidad de páginas; revisa visualmente si alguna cambió."}
              </p>
            ) : (
              <p>Consultando imágenes actuales de ManhwaWeb…</p>
            )}
          </div>
          <button
            type="button"
            className="pub-icon-btn shrink-0"
            aria-label="Cerrar"
            disabled={applying}
            onClick={onClose}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-1 py-2">
          {loading && (
            <div className="flex items-center justify-center gap-2 py-12 text-[14px] text-[#c4c1ce]">
              <LoaderCircle size={18} className="pub-spin" aria-hidden="true" />
              Cargando comparación…
            </div>
          )}

          {!loading && error && (
            <div className="flex items-start gap-2.5 rounded-[10px] border border-[#f59e0b]/40 bg-[#f59e0b]/10 p-4 text-[13px] text-[#fde68a]">
              <AlertTriangle size={18} className="mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {!loading && data && (
            <div className="grid gap-3">
              <div className="hidden grid-cols-2 gap-3 text-[12px] font-semibold uppercase tracking-[0.06em] text-[#c4c1ce] sm:grid">
                <div>Versión local ({data.localCount})</div>
                <div>ManhwaWeb ({data.remoteCount})</div>
              </div>
              {Array.from({ length: maxPages }).map((_, idx) => {
                const local = data.localPages[idx];
                const remote = data.remotePages[idx];
                return (
                  <div
                    key={idx}
                    className="grid grid-cols-1 gap-3 rounded-[10px] border border-white/10 bg-[#17161e] p-2.5 sm:grid-cols-2"
                  >
                    <div className="grid gap-1.5">
                      <span className="text-[11px] font-semibold text-[#b8b3c7]">
                        Pág. {idx + 1} (local)
                      </span>
                      {local ? (
                        <img
                          src={local.previewUrl}
                          alt={`Local página ${idx + 1}`}
                          loading="lazy"
                          className="max-h-72 w-full rounded-[6px] bg-black/40 object-contain"
                        />
                      ) : (
                        <div className="flex h-36 items-center justify-center rounded-[6px] border border-dashed border-white/15 text-[12px] text-[#9b95ab]">
                          No existe en local
                        </div>
                      )}
                    </div>
                    <div className="grid gap-1.5">
                      <span className="text-[11px] font-semibold text-[#c5a6ff]">
                        Pág. {idx + 1} (ManhwaWeb)
                      </span>
                      {remote ? (
                        <img
                          src={remote.proxyUrl}
                          alt={`ManhwaWeb página ${idx + 1}`}
                          loading="lazy"
                          className="max-h-72 w-full rounded-[6px] bg-black/40 object-contain"
                        />
                      ) : (
                        <div className="flex h-36 items-center justify-center rounded-[6px] border border-dashed border-white/15 text-[12px] text-[#9b95ab]">
                          No existe en ManhwaWeb
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="pub-modal-actions shrink-0">
          <button
            type="button"
            className="pub-secondary"
            disabled={applying}
            onClick={onClose}
          >
            <Check size={15} aria-hidden="true" />
            Mantener local
          </button>
          {data && (
            <button
              type="button"
              className="pub-primary"
              disabled={applying}
              onClick={() => void applyRemote()}
            >
              {applying ? (
                <>
                  <LoaderCircle
                    size={15}
                    className="pub-spin"
                    aria-hidden="true"
                  />
                  Encolando actualización…
                </>
              ) : (
                <>
                  <RefreshCw size={15} aria-hidden="true" />
                  Usar versión de ManhwaWeb
                </>
              )}
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
