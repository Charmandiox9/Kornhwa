"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Menu,
  Minimize2,
  Minus,
  MoveHorizontal,
  Plus,
  Square,
  X,
} from "lucide-react";
import type { ChapterSummary } from "@/features/catalog/types";
import { useResource } from "@/hooks/useResource";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import type {
  ReaderBackground,
  ReaderGap,
  useReaderPrefs,
} from "./useReaderPrefs";

export function ReaderDialog({
  title,
  eyebrow,
  variant = "modal",
  children,
  onClose,
}: {
  title: string;
  eyebrow?: string;
  variant?: "modal" | "drawer";
  children: ReactNode;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const isDrawer = variant === "drawer";
  return (
    <dialog
      className={isDrawer ? "reader-dialog reader-drawer" : "reader-dialog"}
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
      <div className={isDrawer ? "reader-drawer-inner" : "p-5"}>
        <div
          className={
            isDrawer
              ? "reader-drawer-head"
              : "mb-4 flex items-center justify-between"
          }
        >
          <div className="min-w-0">
            {eyebrow && <span className="reader-drawer-eyebrow">{eyebrow}</span>}
            <h2>{title}</h2>
          </div>
          <button
            type="button"
            className={
              isDrawer
                ? "reader-drawer-close"
                : "size-11 rounded-xl bg-surface-raised"
            }
            aria-label="Cerrar"
            onClick={onClose}
          >
            <X size={19} />
          </button>
        </div>
        <div className={isDrawer ? "reader-drawer-body" : undefined}>
          {children}
        </div>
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

function ToggleRow({
  sectionLabel,
  title,
  hint,
  checked,
  disabled = false,
  onToggle,
}: {
  sectionLabel: string;
  title: string;
  hint?: string;
  checked: boolean;
  disabled?: boolean;
  onToggle: () => void;
}) {
  return (
    <div className={`reader-pref-row${disabled ? " is-disabled" : ""}`}>
      <div className="min-w-0">
        <span className="reader-pref-label">{sectionLabel}</span>
        <p className="reader-pref-title">{title}</p>
        {hint && <p className="reader-pref-hint">{hint}</p>}
      </div>
      <button
        type="button"
        disabled={disabled}
        aria-pressed={checked}
        aria-label={`${title}: ${checked ? "Sí" : "No"}`}
        onClick={onToggle}
        className={`reader-skew-toggle${checked ? " is-on" : ""}`}
      >
        <span>{checked ? "SÍ" : "NO"}</span>
      </button>
    </div>
  );
}

export function ReaderSettings({
  prefs,
  updatePrefs,
  perWork,
  setPerWork,
}: ReturnType<typeof useReaderPrefs>) {
  const isPaged = prefs.paged;
  const imageScale: "original" | "width" | "screen" = prefs.fitScreen
    ? "screen"
    : prefs.width === "full"
      ? "width"
      : "original";

  return (
    <div className="reader-prefs-stack">
      <div className="reader-pref-group">
        <span className="reader-pref-label">Diseño de lectura</span>
        <div
          className="grid grid-cols-2 gap-2.5"
          role="group"
          aria-label="Diseño de lectura"
        >
          <button
            type="button"
            aria-pressed={!isPaged}
            onClick={() => updatePrefs({ paged: false, doublePage: false })}
            className={`reader-mode-card${!isPaged ? " is-active" : ""}`}
          >
            <Menu size={20} aria-hidden="true" />
            <span>Cascada</span>
          </button>
          <button
            type="button"
            aria-pressed={isPaged}
            onClick={() => updatePrefs({ paged: true })}
            className={`reader-mode-card${isPaged ? " is-active" : ""}`}
          >
            <Square size={18} aria-hidden="true" />
            <span>Página</span>
          </button>
        </div>
      </div>

      <div className="reader-pref-group">
        <span className="reader-pref-label">Nivel de zoom</span>
        <div className="reader-zoom-row">
          <button
            type="button"
            className="reader-zoom-btn"
            aria-label="Reducir zoom"
            disabled={prefs.zoom <= 50}
            onClick={() =>
              updatePrefs({ zoom: Math.max(50, prefs.zoom - 10) })
            }
          >
            <Minus size={15} />
          </button>
          <input
            type="range"
            aria-label="Nivel de zoom"
            min={50}
            max={200}
            step={10}
            value={prefs.zoom}
            onChange={(e) => updatePrefs({ zoom: Number(e.target.value) })}
            className="reader-zoom-slider"
          />
          <button
            type="button"
            className="reader-zoom-btn"
            aria-label="Aumentar zoom"
            disabled={prefs.zoom >= 200}
            onClick={() =>
              updatePrefs({ zoom: Math.min(200, prefs.zoom + 10) })
            }
          >
            <Plus size={15} />
          </button>
          <button
            type="button"
            className="reader-zoom-value"
            title="Restablecer zoom a 100%"
            onClick={() => updatePrefs({ zoom: 100 })}
          >
            {prefs.zoom}%
          </button>
        </div>
      </div>

      <div className="reader-pref-group">
        <span className="reader-pref-label">Escala de imagen</span>
        <div
          className="grid grid-cols-3 gap-2"
          role="group"
          aria-label="Escala de imagen"
        >
          <button
            type="button"
            aria-pressed={imageScale === "original"}
            onClick={() => updatePrefs({ width: "720", fitScreen: false })}
            className={`reader-mode-card reader-mode-card-sm${imageScale === "original" ? " is-active" : ""}`}
          >
            <Minimize2 size={18} aria-hidden="true" />
            <span>Original</span>
          </button>
          <button
            type="button"
            aria-pressed={imageScale === "width"}
            onClick={() => updatePrefs({ width: "full", fitScreen: false })}
            className={`reader-mode-card reader-mode-card-sm${imageScale === "width" ? " is-active" : ""}`}
          >
            <MoveHorizontal size={18} aria-hidden="true" />
            <span>Ancho</span>
          </button>
          <button
            type="button"
            aria-pressed={imageScale === "screen"}
            onClick={() => updatePrefs({ width: "full", fitScreen: true })}
            className={`reader-mode-card reader-mode-card-sm${imageScale === "screen" ? " is-active" : ""}`}
          >
            <Maximize2 size={18} aria-hidden="true" />
            <span>Pantalla</span>
          </button>
        </div>
      </div>

      <div className="reader-pref-group">
        <span className="reader-pref-label">Espaciado de página</span>
        <div
          className="grid grid-cols-3 gap-2"
          role="group"
          aria-label="Espaciado de página"
        >
          {(
            [
              { value: 0, label: "Sin" },
              { value: 4, label: "Pequeño" },
              { value: 12, label: "Medio" },
            ] as const
          ).map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={prefs.gap === option.value}
              onClick={() => updatePrefs({ gap: option.value as ReaderGap })}
              className={`reader-gap-pill${prefs.gap === option.value ? " is-active" : ""}`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <div className="reader-pref-toggles">
        <ToggleRow
          sectionLabel="Doble página"
          title="Mostrar dos páginas"
          checked={isPaged && prefs.doublePage}
          disabled={!isPaged}
          onToggle={() => updatePrefs({ doublePage: !prefs.doublePage })}
        />

        <ToggleRow
          sectionLabel="Navegación RTL"
          title="Invertir dirección"
          checked={prefs.direction === "rtl"}
          onToggle={() =>
            updatePrefs({
              direction: prefs.direction === "rtl" ? "ltr" : "rtl",
            })
          }
        />

        <ToggleRow
          sectionLabel="Tap en costados"
          title="Navegar tocando los bordes"
          checked={prefs.gestures}
          onToggle={() => updatePrefs({ gestures: !prefs.gestures })}
        />

        <ToggleRow
          sectionLabel="Swipe entre capítulos"
          title="Deslizar para cambiar capítulo"
          hint="Desactívalo si haces zoom frecuentemente"
          checked={prefs.swipeChapters}
          onToggle={() => updatePrefs({ swipeChapters: !prefs.swipeChapters })}
        />

        <ToggleRow
          sectionLabel="Salto automático"
          title="Avanzar al terminar capítulo"
          hint="Countdown de 5s al llegar al final"
          checked={prefs.autoNextChapter}
          onToggle={() =>
            updatePrefs({ autoNextChapter: !prefs.autoNextChapter })
          }
        />

        <ToggleRow
          sectionLabel="Marcar anteriores como leídos"
          title="Preguntar al leer un capítulo"
          hint="Pregunta si quieres marcar capítulos previos como leídos"
          checked={prefs.askMarkPrevious}
          onToggle={() =>
            updatePrefs({ askMarkPrevious: !prefs.askMarkPrevious })
          }
        />
      </div>

      <details className="reader-pref-extra">
        <summary>Más ajustes</summary>
        <div className="mt-3 grid gap-3">
          <label className="flex min-h-10 cursor-pointer items-center gap-2.5 text-[13px] text-[#d5d0e3]">
            <input
              type="checkbox"
              checked={perWork}
              onChange={(e) => setPerWork(e.target.checked)}
              className="accent-[#7946e8]"
            />
            Guardar ajustes solo para esta obra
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
              className="reader-zoom-slider"
            />
          </label>
          <label className="flex min-h-10 cursor-pointer items-center gap-2.5 text-[13px] text-[#d5d0e3]">
            <input
              type="checkbox"
              checked={prefs.nightMode}
              onChange={(e) => updatePrefs({ nightMode: e.target.checked })}
              className="accent-[#7946e8]"
            />
            Modo nocturno (filtro cálido)
          </label>
        </div>
      </details>
    </div>
  );
}
