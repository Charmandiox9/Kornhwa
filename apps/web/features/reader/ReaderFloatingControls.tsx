"use client";

import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Maximize,
  Minimize,
  Pause,
  Play,
  Share2,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { sileo } from "sileo";

export interface ReaderAutoScrollControls {
  active: boolean;
  paused: boolean;
  speed: number;
  direction: "down" | "up";
  toggle: () => void;
  stop: () => void;
  togglePause: () => void;
  cycleSpeed: () => void;
  toggleDirection: () => void;
}

export interface ReaderFloatingControlsProps {
  chapterNumber: string;
  prevChapterId?: string | null;
  nextChapterId?: string | null;
  hidden: boolean;
  isPaged: boolean;
  canFullscreen: boolean;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  onOpenChapters: () => void;
  onOpenSettings: () => void;
  onToggleHideUI: () => void;
  autoScroll: ReaderAutoScrollControls;
}

const PILL_ACTION_BTN =
  "inline-flex min-h-10 min-w-10 items-center justify-center rounded-full text-[#f6f5fa] transition-colors duration-150 motion-reduce:transition-none hover:bg-white/10 hover:text-[#b497ff] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b497ff] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0c0c0f]";

const DOCK_ACTION_BTN =
  "inline-flex min-h-10 min-w-10 items-center justify-center rounded-xl text-[#f6f5fa] transition-[background-color,color,opacity] duration-150 motion-reduce:transition-none hover:bg-white/10 hover:text-[#b497ff] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b497ff] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0c0c0f]";

export function ReaderFloatingControls({
  chapterNumber,
  prevChapterId,
  nextChapterId,
  hidden,
  isPaged,
  canFullscreen,
  isFullscreen,
  onToggleFullscreen,
  onOpenChapters,
  onOpenSettings,
  onToggleHideUI,
  autoScroll,
}: ReaderFloatingControlsProps) {
  async function handleShare() {
    const url = window.location.href;
    if (
      typeof navigator !== "undefined" &&
      typeof navigator.share === "function"
    ) {
      try {
        await navigator.share({
          title:
            typeof document !== "undefined"
              ? document.title
              : `Capítulo ${chapterNumber}`,
          url,
        });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
      }
    }

    try {
      if (
        typeof navigator !== "undefined" &&
        navigator.clipboard?.writeText
      ) {
        await navigator.clipboard.writeText(url);
        sileo.success({ title: "Enlace copiado" });
        return;
      }
    } catch {
      // Handled by error notification below.
    }

    sileo.error({ title: "No se pudo copiar el enlace" });
  }

  return (
    <>
      {!isPaged && autoScroll.active && (
        <div
          role="region"
          aria-label="Controles de desplazamiento automático"
          className="fixed bottom-[calc(134px+env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-40 flex max-w-[calc(100vw-24px)] items-center gap-1 rounded-full border border-white/15 bg-[#0c0c0f]/90 p-1.5 backdrop-blur-xl shadow-2xl"
        >
          <button
            type="button"
            onClick={autoScroll.toggleDirection}
            aria-label={
              autoScroll.direction === "down"
                ? "Cambiar dirección a subir"
                : "Cambiar dirección a bajar"
            }
            title={
              autoScroll.direction === "down"
                ? "Desplazando hacia abajo"
                : "Desplazando hacia arriba"
            }
            className={PILL_ACTION_BTN}
          >
            {autoScroll.direction === "down" ? (
              <ArrowDown size={17} aria-hidden="true" />
            ) : (
              <ArrowUp size={17} aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={autoScroll.cycleSpeed}
            aria-label={`Velocidad de desplazamiento ${autoScroll.speed}x, cambiar velocidad`}
            title="Cambiar velocidad"
            className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-full px-3 text-xs font-semibold tabular-nums text-[#b497ff] transition-colors duration-150 motion-reduce:transition-none hover:bg-white/10 hover:text-[#f6f5fa] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b497ff] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0c0c0f]"
          >
            {autoScroll.speed}x
          </button>

          <button
            type="button"
            onClick={autoScroll.togglePause}
            aria-label={
              autoScroll.paused
                ? "Reanudar desplazamiento automático"
                : "Pausar desplazamiento automático"
            }
            title={autoScroll.paused ? "Reanudar" : "Pausar"}
            className={PILL_ACTION_BTN}
          >
            {autoScroll.paused ? (
              <Play size={17} aria-hidden="true" />
            ) : (
              <Pause size={17} aria-hidden="true" />
            )}
          </button>

          {canFullscreen && (
            <button
              type="button"
              onClick={onToggleFullscreen}
              aria-label={
                isFullscreen
                  ? "Salir de pantalla completa"
                  : "Pantalla completa"
              }
              title={
                isFullscreen
                  ? "Salir de pantalla completa"
                  : "Pantalla completa"
              }
              className={PILL_ACTION_BTN}
            >
              {isFullscreen ? (
                <Minimize size={17} aria-hidden="true" />
              ) : (
                <Maximize size={17} aria-hidden="true" />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={autoScroll.stop}
            aria-label="Detener desplazamiento automático"
            title="Detener desplazamiento automático"
            className={PILL_ACTION_BTN}
          >
            <X size={17} aria-hidden="true" />
          </button>
        </div>
      )}

      <nav
        aria-label="Navegación de capítulos"
        className={
          "fixed bottom-[calc(70px+env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-40 flex max-w-[calc(100vw-24px)] items-center gap-1 rounded-full border border-white/15 bg-[#0c0c0f]/90 p-1.5 backdrop-blur-xl shadow-2xl transition-[opacity,transform] duration-200 motion-reduce:transition-none " +
          (hidden
            ? "pointer-events-none opacity-0 translate-y-2 has-[:focus-visible]:pointer-events-auto has-[:focus-visible]:opacity-100 has-[:focus-visible]:translate-y-0"
            : "opacity-100 translate-y-0")
        }
      >
        {prevChapterId ? (
          <a
            href={`/leer/${encodeURIComponent(prevChapterId)}`}
            aria-label="Capítulo anterior"
            title="Capítulo anterior"
            className={PILL_ACTION_BTN}
          >
            <ChevronLeft size={18} aria-hidden="true" />
          </a>
        ) : (
          <button
            type="button"
            disabled
            aria-label="No hay capítulo anterior"
            className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-full text-[#f6f5fa]/40 disabled:pointer-events-none"
          >
            <ChevronLeft size={18} aria-hidden="true" />
          </button>
        )}

        <button
          type="button"
          onClick={onOpenChapters}
          aria-label={`Elegir capítulo, capítulo ${chapterNumber}`}
          className="inline-flex min-h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-xs font-semibold tracking-wider text-[#f6f5fa] transition-colors duration-150 motion-reduce:transition-none hover:bg-white/10 hover:text-[#b497ff] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b497ff] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0c0c0f]"
        >
          <span>CAP {chapterNumber}</span>
          <ChevronDown
            size={15}
            className="text-[#b497ff]"
            aria-hidden="true"
          />
        </button>

        {nextChapterId ? (
          <a
            href={`/leer/${encodeURIComponent(nextChapterId)}`}
            aria-label="Capítulo siguiente"
            title="Capítulo siguiente"
            className={PILL_ACTION_BTN}
          >
            <ChevronRight size={18} aria-hidden="true" />
          </a>
        ) : (
          <button
            type="button"
            disabled
            aria-label="No hay capítulo siguiente"
            className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-full text-[#f6f5fa]/40 disabled:pointer-events-none"
          >
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        )}
      </nav>

      <div
        role="toolbar"
        aria-label="Acciones rápidas del lector"
        className={
          `fixed right-3 sm:right-5 ${!isPaged && autoScroll.active ? "bottom-36 sm:bottom-24" : "bottom-24"} z-30 flex flex-col gap-1 rounded-2xl p-1.5 transition-[opacity,background-color,border-color] duration-200 motion-reduce:transition-none ` +
          (hidden
            ? "pointer-events-none border border-transparent bg-transparent shadow-none backdrop-blur-none"
            : "border border-white/10 bg-[#0c0c0f]/80 backdrop-blur-xl shadow-2xl")
        }
      >
        {!isPaged && (
          <button
            type="button"
            onClick={autoScroll.toggle}
            aria-label={
              autoScroll.active
                ? "Desactivar desplazamiento automático"
                : "Activar desplazamiento automático"
            }
            aria-pressed={autoScroll.active}
            title="Desplazamiento automático"
            className={
              DOCK_ACTION_BTN +
              (autoScroll.active
                ? " bg-[#7946e8]/30 text-[#b497ff]"
                : "") +
              (hidden ? " pointer-events-none opacity-0" : " opacity-100")
            }
          >
            <ArrowDown size={18} aria-hidden="true" />
          </button>
        )}

        <button
          type="button"
          onClick={onToggleHideUI}
          aria-label={hidden ? "Mostrar controles" : "Ocultar controles"}
          aria-pressed={hidden}
          title={hidden ? "Mostrar controles" : "Ocultar controles"}
          className={
            DOCK_ACTION_BTN +
            (hidden
              ? " pointer-events-auto border border-white/10 bg-[#0c0c0f]/80 backdrop-blur-xl opacity-0 hover:opacity-100 focus-visible:opacity-100"
              : " opacity-100")
          }
        >
          {hidden ? (
            <Eye size={18} aria-hidden="true" />
          ) : (
            <EyeOff size={18} aria-hidden="true" />
          )}
        </button>

        <button
          type="button"
          onClick={() => void handleShare()}
          aria-label="Compartir capítulo"
          title="Compartir capítulo"
          className={
            DOCK_ACTION_BTN +
            (hidden ? " pointer-events-none opacity-0" : " opacity-100")
          }
        >
          <Share2 size={18} aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Abrir ajustes de lectura"
          title="Ajustes de lectura"
          className={
            DOCK_ACTION_BTN +
            (hidden ? " pointer-events-none opacity-0" : " opacity-100")
          }
        >
          <SlidersHorizontal size={18} aria-hidden="true" />
        </button>
      </div>
    </>
  );
}
