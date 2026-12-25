"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { X, ChevronLeft, ChevronRight } from "lucide-react";
import type { ChapterSummary } from "@/features/catalog/types";
import { useResource } from "@/hooks/useResource";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import type {
  ReaderWidth,
  ReaderGap,
  ReaderBackground,
  useReaderPrefs,
} from "./useReaderPrefs";

export function ReaderDialog({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      className="reader-dialog"
      aria-label={title}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="p-5">
        <div className="mb-4 flex items-center justify-between">
          <h2>{title}</h2>
          <button
            className="size-11 rounded-xl bg-surface-raised"
            aria-label="Cerrar"
            onClick={onClose}
          >
            <X size={19} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export function ChapterPicker({ workId, id }: { workId: string; id: string }) {
  const [query, setQuery] = useState("");
  const [cursors, setCursors] = useState<string[]>([]);
  const params = new URLSearchParams({ order: "desc", limit: "25" });
  if (query.trim()) params.set("q", query.trim());
  if (cursors.length) params.set("cursor", cursors[cursors.length - 1]);
  const { result, loading, failed, reload } = useResource<{
    items: ChapterSummary[];
    nextCursor: string | null;
  }>(
    "/api/catalog/works/" + encodeURIComponent(workId) + "/chapters?" + params,
  );
  return (
    <>
      <Input
        type="search"
        placeholder="Número o título"
        aria-label="Buscar capítulo"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setCursors([]);
        }}
      />
      <div className="reader-chapters my-3 overflow-y-auto">
        {loading ? (
          <p role="status">Cargando capítulos…</p>
        ) : failed ? (
          <Button onClick={reload}>Reintentar</Button>
        ) : result?.items.length ? (
          result.items.map((ch) => (
            <a
              key={ch.id}
              aria-current={ch.id === id ? "page" : undefined}
              className="min-h-12 rounded-lg px-3 py-2 text-sm hover:bg-surface-raised aria-[current]:bg-[#362955] aria-[current]:text-accent"
              href={"/leer/" + ch.id}
            >
              <strong className="shrink-0">Cap. {ch.number}</strong>
              <span className="truncate">{ch.title}</span>
              {ch.id === id && <span className="ml-auto">Actual</span>}
            </a>
          ))
        ) : (
          <p role="status">No hay capítulos que coincidan.</p>
        )}
      </div>
      <div className="flex items-center justify-between gap-1">
        <Button
          variant="secondary"
          disabled={loading || !cursors.length}
          onClick={() => setCursors((c) => c.slice(0, -1))}
        >
          <ChevronLeft size={16} />
          Anterior
        </Button>
        <Button
          variant="secondary"
          disabled={loading || failed || !result?.nextCursor}
          onClick={() => setCursors((c) => [...c, result!.nextCursor!])}
        >
          Siguiente
          <ChevronRight size={16} />
        </Button>
      </div>
    </>
  );
}

export function ReaderSettings({
  prefs,
  updatePrefs,
  perWork,
  setPerWork,
}: ReturnType<typeof useReaderPrefs>) {
  const single = prefs.paged;
  return (
    <>
      <label className="mb-4 flex min-h-11 items-center gap-3 rounded-lg border border-[#7946e8]/30 bg-[#121215] px-3 text-sm">
        <input
          type="checkbox"
          checked={perWork}
          onChange={(e) => setPerWork(e.target.checked)}
          className="accent-[#7946e8]"
        />
        Ajustes propios de esta obra
      </label>
      <div className="mb-4 grid gap-2">
        <span className="text-[13px] font-semibold text-[#b8b3c7]">
          Modo de lectura
        </span>
        <div
          className="grid grid-cols-3 gap-2 max-[480px]:grid-cols-1"
          role="group"
          aria-label="Modo de lectura en ajustes"
        >
          {(
            [
              {
                label: "Continuo",
                active: !prefs.paged,
                patch: { paged: false, doublePage: false },
              },
              {
                label: "Por páginas",
                active: prefs.paged && !prefs.doublePage,
                patch: { paged: true, doublePage: false },
              },
              {
                label: "Manga (2 págs.)",
                active: prefs.paged && prefs.doublePage,
                patch: { paged: true, doublePage: true },
              },
            ] as const
          ).map((mode) => (
            <button
              key={mode.label}
              type="button"
              aria-pressed={mode.active}
              onClick={() => updatePrefs(mode.patch)}
              className={`min-h-11 rounded-[10px] border px-2.5 text-[13px] font-[650] transition-colors motion-reduce:transition-none ${
                mode.active
                  ? "border-[#7946e8] bg-[#7946e8]/20 text-[#b497ff]"
                  : "border-white/15 bg-[#121215] text-[#f5f2fa] hover:border-[#7946e8] hover:text-[#b497ff]"
              }`}
            >
              {mode.label}
            </button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-4 max-[641px]:grid-cols-1">
        <label className="grid gap-1.5 text-[13px]">
          <span className="text-[#b8b3c7]">Ancho</span>
          <select
            value={prefs.width}
            onChange={(e) =>
              updatePrefs({ width: e.target.value as ReaderWidth })
            }
          >
            <option value="600">Compacto (600 px)</option>
            <option value="720">Estándar (720 px)</option>
            <option value="900">Amplio (900 px)</option>
            <option value="1100">Extra amplio (1100 px)</option>
            <option value="full">Ancho completo</option>
          </select>
        </label>
        <label className="grid gap-1.5 text-[13px]">
          <span className="text-[#b8b3c7]">Fondo</span>
          <select
            value={prefs.background}
            onChange={(e) =>
              updatePrefs({
                background: e.target.value as ReaderBackground,
              })
            }
          >
            <option value="dark">Negro</option>
            <option value="gray">Gris oscuro</option>
            <option value="light">Blanco suave</option>
          </select>
        </label>
        <label className="grid gap-1.5 text-[13px]">
          <span className="text-[#b8b3c7]">Dirección (paginado)</span>
          <select
            value={prefs.direction}
            onChange={(e) =>
              updatePrefs({
                direction: e.target.value === "rtl" ? "rtl" : "ltr",
              })
            }
          >
            <option value="ltr">Occidental (izq. → der.)</option>
            <option value="rtl">Japonesa (der. → izq.)</option>
          </select>
          <span className="text-[11px] leading-[1.35] text-[#9e99b0]">
            Solo aplica en modo «Por páginas» y doble página. Invierte el orden
            visual y las flechas ← / →.
          </span>
        </label>
        <label className="grid gap-1.5 text-[13px]">
          <span className="text-[#b8b3c7]">Separación (continuo)</span>
          <select
            value={String(prefs.gap)}
            onChange={(e) =>
              updatePrefs({ gap: Number(e.target.value) as ReaderGap })
            }
          >
            <option value="0">Sin espacio (0 px)</option>
            <option value="4">Ajustada (4 px)</option>
            <option value="12">Media (12 px)</option>
            <option value="24">Amplia (24 px)</option>
          </select>
        </label>
      </div>
      <div className="mt-4 grid gap-3 border-t border-white/10 pt-3">
        <div className="grid gap-1 text-[13px]">
          <div className="flex items-center justify-between text-[#b8b3c7]">
            <label htmlFor="reader-zoom-range">Nivel de zoom</label>
            <div className="flex items-center gap-2">
              <span>{prefs.zoom}%</span>
              <button
                type="button"
                onClick={() => updatePrefs({ zoom: 100 })}
                disabled={prefs.zoom === 100}
                className="rounded-md border border-white/15 bg-[#121215] px-2 py-0.5 text-[11px] font-semibold text-[#b497ff] transition-colors hover:border-[#7946e8] disabled:opacity-40 motion-reduce:transition-none"
              >
                100%
              </button>
            </div>
          </div>
          <input
            id="reader-zoom-range"
            type="range"
            aria-label="Nivel de zoom"
            min={50}
            max={200}
            step={10}
            value={prefs.zoom}
            onChange={(e) => updatePrefs({ zoom: Number(e.target.value) })}
            className="h-9 w-full accent-[#7946e8]"
          />
        </div>
        <label className="grid gap-1 text-[13px]">
          <span className="flex items-center justify-between text-[#b8b3c7]">
            <span>Brillo de página</span>
            <span>{prefs.brightness}%</span>
          </span>
          <input
            type="range"
            aria-label="Brillo de página"
            min={50}
            max={100}
            step={5}
            value={prefs.brightness}
            onChange={(e) =>
              updatePrefs({ brightness: Number(e.target.value) })
            }
            className="h-9 w-full accent-[#7946e8]"
          />
        </label>
        <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-[13px]">
          <input
            type="checkbox"
            checked={prefs.nightMode}
            onChange={(e) => updatePrefs({ nightMode: e.target.checked })}
            className="accent-[#7946e8]"
          />
          Modo de lectura nocturna (filtro cálido)
        </label>
        <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-[13px]">
          <input
            type="checkbox"
            checked={prefs.autoNextChapter}
            onChange={(e) =>
              updatePrefs({ autoNextChapter: e.target.checked })
            }
            className="accent-[#7946e8]"
          />
          Salto automático al siguiente capítulo (cuenta regresiva de 5 s)
        </label>
        <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-[13px]">
          <input
            type="checkbox"
            checked={prefs.swipeChapters}
            onChange={(e) => updatePrefs({ swipeChapters: e.target.checked })}
            className="accent-[#7946e8]"
          />
          Deslizar para cambiar de capítulo
        </label>
      </div>
      {single && (
        <label className="mt-3 flex min-h-11 cursor-pointer items-center gap-2.5 text-[13px]">
          <input
            type="checkbox"
            checked={prefs.doublePage}
            onChange={(e) => updatePrefs({ doublePage: e.target.checked })}
            className="accent-[#7946e8]"
          />
          Mostrar doble página en pantallas anchas
        </label>
      )}

      {single && (
        <>
          <label className="mt-3 flex min-h-11 cursor-pointer items-center gap-2.5 text-[13px]">
            <input
              type="checkbox"
              checked={prefs.fitScreen}
              onChange={(e) => updatePrefs({ fitScreen: e.target.checked })}
              className="accent-[#7946e8]"
            />
            Ajustar página a la altura de la pantalla
          </label>
          <label className="flex min-h-11 items-center gap-2.5 text-sm">
            <input
              type="checkbox"
              checked={prefs.gestures}
              onChange={(e) => updatePrefs({ gestures: e.target.checked })}
              className="accent-[#7946e8]"
            />
            Toques y deslizamientos
          </label>
          {prefs.gestures && (
            <p className="m-0 text-xs text-muted">
              Toca {prefs.direction === "rtl" ? "la izquierda" : "la derecha"}{" "}
              para avanzar o desliza en sentido contrario. El centro muestra u
              oculta los controles.
            </p>
          )}
        </>
      )}
    </>
  );
}
