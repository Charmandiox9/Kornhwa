import { useCallback, useEffect, useRef, useState } from "react";
import { sileo } from "sileo";
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  GalleryHorizontal,
  LayoutGrid,
  List,
  Rows3,
  Square,
  Trash2,
} from "lucide-react";
import {
  extractImageFromDataTransfer,
  readImageFromClipboard,
} from "./clipboardCover";
import { useReaderGestures } from "@/features/reader/useReaderGestures";
import {
  READER_BG_CSS,
  READER_WIDTH_CSS,
  type ReadingDirection,
  useReaderPrefs,
} from "@/features/reader/useReaderPrefs";
import { type PublisherModel } from "./useStudio";

type PreviewMode = "continuous" | "paged" | "spread";

const REPLACE_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

function isSupportedReplaceImage(file: File): boolean {
  return (
    REPLACE_IMAGE_TYPES.has(file.type) || /\.(jpe?g|png|webp)$/i.test(file.name)
  );
}

export function PageArrangement({
  model,
  setLightboxIndex,
}: {
  model: PublisherModel;
  setLightboxIndex: (index: number) => void;
}) {
  const {
    progress,
    preview,
    setUndoPages,
    draftPages,
    setDraftPages,
    draggingPageIndex,
    setDraggingPageIndex,
    dragOverPageIndex,
    setDragOverPageIndex,
    drag,
    work,
    chapter,
    upload,
    move,
    pages,
    editable,
  } = model;
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [compactView, setCompactView] = useState(false);
  const [replaceDropId, setReplaceDropId] = useState<string | null>(null);
  const [pastingPageId, setPastingPageId] = useState<string | null>(null);

  async function handlePasteReplace(pageId: string) {
    if (!editable || draftPages || progress !== null || pastingPageId) return;
    setPastingPageId(pageId);
    try {
      const { file, error } = await readImageFromClipboard();
      if (error) {
        sileo.warning({ title: error });
        return;
      }
      if (!file || !isSupportedReplaceImage(file)) {
        sileo.warning({
          title: "El portapapeles no contiene una imagen JPG, PNG o WebP.",
        });
        return;
      }
      upload([file], pageId);
    } finally {
      setPastingPageId(null);
    }
  }
  const { prefs: readerPrefs, ready: readerPrefsReady } = useReaderPrefs(
    work?.id,
    work?.type,
  );
  const [previewMode, setPreviewMode] = useState<PreviewMode>(() =>
    readerPrefs.paged
      ? readerPrefs.doublePage
        ? "spread"
        : "paged"
      : "continuous",
  );
  const [previewIndex, setPreviewIndex] = useState(0);
  const [previewDirOverride, setPreviewDirOverride] =
    useState<ReadingDirection | null>(null);
  const [isWide, setIsWide] = useState(false);
  const previewDir: ReadingDirection =
    previewDirOverride ?? readerPrefs.direction;
  const syncedWorkRef = useRef<string | null>(null);

  useEffect(() => {
    if (!readerPrefsReady) return;
    const token = `${work?.id ?? ""}:${work?.type ?? ""}`;
    if (syncedWorkRef.current === token) return;
    syncedWorkRef.current = token;
    setPreviewMode(
      readerPrefs.paged
        ? readerPrefs.doublePage
          ? "spread"
          : "paged"
        : "continuous",
    );
  }, [
    readerPrefsReady,
    readerPrefs.paged,
    readerPrefs.doublePage,
    work?.id,
    work?.type,
  ]);

  const isPaginated = previewMode !== "continuous";
  const totalPages = pages.length;
  const spreadStep = previewMode === "spread" && isWide ? 2 : 1;

  const goPrev = useCallback(() => {
    setPreviewIndex((prev) => {
      if (totalPages === 0) return 0;
      const clamped = Math.min(prev, totalPages - 1);
      const currentStart =
        spreadStep === 2 ? Math.floor(clamped / 2) * 2 : clamped;
      return Math.max(0, currentStart - spreadStep);
    });
  }, [spreadStep, totalPages]);

  const goNext = useCallback(() => {
    setPreviewIndex((prev) => {
      if (totalPages === 0) return 0;
      const clamped = Math.min(prev, totalPages - 1);
      const currentStart =
        spreadStep === 2 ? Math.floor(clamped / 2) * 2 : clamped;
      const nextStart = currentStart + spreadStep;
      return nextStart < totalPages ? nextStart : currentStart;
    });
  }, [spreadStep, totalPages]);

  const gestureHandlers = useReaderGestures({
    enabled: preview && isPaginated && totalPages > 0,
    direction: previewDir,
    onPrevious: goPrev,
    onNext: goNext,
    onCenter: () => {},
  });

  useEffect(() => {
    setSelectedIds([]);
  }, [model.chapter?.id, model.chapter?.revisionId]);

  useEffect(() => {
    setPreviewIndex(0);
  }, [model.chapter?.id, model.chapter?.revisionId, preview]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(min-width: 800px)");
    const sync = () => setIsWide(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    if (!preview || !isPaginated || totalPages === 0) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
        return;
      }
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        if (previewDir === "ltr") goPrev();
        else goNext();
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        if (previewDir === "ltr") goNext();
        else goPrev();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [preview, isPaginated, totalPages, previewDir, goPrev, goNext]);

  if (!work || !chapter) return null;

  const safeIndex =
    totalPages === 0 ? 0 : Math.min(previewIndex, totalPages - 1);
  const spreadStart =
    spreadStep === 2 ? Math.floor(safeIndex / 2) * 2 : safeIndex;
  const visiblePages = isPaginated
    ? pages.slice(spreadStart, spreadStart + spreadStep)
    : pages;
  const canPrev = spreadStart > 0;
  const canNext = spreadStart + spreadStep < totalPages;
  const pageLabel =
    totalPages === 0
      ? "Sin páginas"
      : visiblePages.length === 2
        ? `Páginas ${spreadStart + 1}–${spreadStart + 2} de ${totalPages}`
        : `Página ${spreadStart + 1} de ${totalPages}`;

  const selectedSet = new Set(selectedIds);
  const validSelectedCount = pages.filter((p) => selectedSet.has(p.id)).length;
  function toggleSelected(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  function moveSelected(direction: -1 | 1) {
    if (!validSelectedCount) return;
    const next = [...pages];
    let changed = false;
    if (direction === -1) {
      for (let i = 1; i < next.length; i += 1) {
        if (selectedSet.has(next[i].id) && !selectedSet.has(next[i - 1].id)) {
          [next[i - 1], next[i]] = [next[i], next[i - 1]];
          changed = true;
        }
      }
    } else {
      for (let i = next.length - 2; i >= 0; i -= 1) {
        if (selectedSet.has(next[i].id) && !selectedSet.has(next[i + 1].id)) {
          [next[i], next[i + 1]] = [next[i + 1], next[i]];
          changed = true;
        }
      }
    }
    if (!changed) return;
    setUndoPages(pages);
    setDraftPages(next);
  }

  function removeSelected() {
    if (!validSelectedCount) return;
    const remaining = pages.filter((p) => !selectedSet.has(p.id));
    if (remaining.length === 0) return;
    setUndoPages(pages);
    setDraftPages(remaining);
    setSelectedIds([]);
  }
  return (
    <>
      {" "}
      {editable && !preview && pages.length > 1 && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-white/10 bg-[#171620] px-3 py-2 text-[13px]">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="pub-secondary min-h-10"
              onClick={() =>
                setSelectedIds(
                  validSelectedCount === pages.length
                    ? []
                    : pages.map((p) => p.id),
                )
              }
            >
              {validSelectedCount === pages.length ? (
                <Square size={15} />
              ) : (
                <CheckSquare size={15} />
              )}
              {validSelectedCount === pages.length
                ? "Limpiar selección"
                : "Seleccionar todas"}
            </button>
            {validSelectedCount > 0 && (
              <>
                <span className="text-[#c5a6ff] font-semibold">
                  {validSelectedCount} seleccionada
                  {validSelectedCount === 1 ? "" : "s"}
                </span>
                <button
                  type="button"
                  className="pub-secondary min-h-10"
                  onClick={() => moveSelected(-1)}
                >
                  <ArrowUp size={15} />
                  Subir bloque
                </button>
                <button
                  type="button"
                  className="pub-secondary min-h-10"
                  onClick={() => moveSelected(1)}
                >
                  <ArrowDown size={15} />
                  Bajar bloque
                </button>
                <button
                  type="button"
                  className="pub-secondary danger min-h-10"
                  disabled={validSelectedCount >= pages.length}
                  onClick={removeSelected}
                >
                  <Trash2 size={15} />
                  Eliminar seleccionadas
                </button>
              </>
            )}
          </div>
          <button
            type="button"
            className="pub-secondary min-h-10"
            aria-pressed={compactView}
            onClick={() => setCompactView((prev) => !prev)}
          >
            {compactView ? <LayoutGrid size={15} /> : <List size={15} />}
            {compactView ? "Cuadrícula" : "Lista compacta"}
          </button>
        </div>
      )}
      {preview ? (
        <div
          className="pub-preview rounded-[14px] p-3"
          style={{
            background: READER_BG_CSS[readerPrefs.background],
            gap: isPaginated ? "12px" : `${readerPrefs.gap}px`,
            display: "grid",
            justifyItems: "center",
          }}
          aria-label="Vista previa privada del borrador"
        >
          <div className="flex w-full flex-wrap items-center justify-between gap-2 rounded-[12px] border border-white/10 bg-[#171620]/95 px-3 py-2">
            <span className="rounded-full border border-white/20 bg-[#171620] px-3 py-1 text-[12px] text-[#c5a6ff]">
              Vista previa privada (no afecta historial ni métricas)
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="Modo de vista previa"
                className="flex flex-wrap items-center gap-1"
              >
                {(
                  [
                    { id: "continuous", label: "Continuo", Icon: Rows3 },
                    {
                      id: "paged",
                      label: "Por páginas",
                      Icon: GalleryHorizontal,
                    },
                    { id: "spread", label: "Manga (2 págs.)", Icon: BookOpen },
                  ] as const
                ).map(({ id, label, Icon }) => {
                  const active = previewMode === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setPreviewMode(id)}
                      className={`inline-flex min-h-11 items-center gap-1.5 rounded-[10px] border px-3 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c5a6ff] ${
                        active
                          ? "border-[#c5a6ff]/70 bg-[#c5a6ff]/20 text-[#f5f0ff]"
                          : "border-white/15 bg-white/5 text-white/80 hover:bg-white/10 hover:text-white"
                      }`}
                    >
                      <Icon size={16} aria-hidden="true" />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>
              {isPaginated && (
                <button
                  type="button"
                  aria-pressed={previewDir === "rtl"}
                  aria-label={`Dirección de lectura: ${
                    previewDir === "ltr"
                      ? "izquierda a derecha. Cambiar a derecha a izquierda"
                      : "derecha a izquierda. Cambiar a izquierda a derecha"
                  }`}
                  onClick={() =>
                    setPreviewDirOverride(previewDir === "ltr" ? "rtl" : "ltr")
                  }
                  className="inline-flex min-h-11 items-center rounded-[10px] border border-white/15 bg-white/5 px-3 text-[13px] font-medium text-white/90 transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c5a6ff]"
                >
                  {previewDir === "ltr" ? "Izq. → Der." : "Der. → Izq."}
                </button>
              )}
            </div>
          </div>

          {!isPaginated ? (
            pages.map((p, i) => (
              <img
                key={p.id + ":" + chapter.version}
                src={`/api/studio/pages/${p.id}?v=${chapter.version}`}
                alt={"Página " + (i + 1)}
                loading="lazy"
                style={{ width: READER_WIDTH_CSS[readerPrefs.width] }}
              />
            ))
          ) : totalPages === 0 ? (
            <p className="py-12 text-[14px] text-white/70">
              No hay páginas para previsualizar.
            </p>
          ) : (
            <>
              <div
                {...gestureHandlers}
                className="flex min-h-[40dvh] w-full select-none items-center justify-center touch-pan-y"
              >
                {previewMode === "spread" &&
                isWide &&
                visiblePages.length === 2 ? (
                  <div
                    className="grid max-w-full grid-cols-2 items-center gap-1"
                    dir={previewDir}
                  >
                    <img
                      key={visiblePages[0].id + ":" + chapter.version}
                      src={`/api/studio/pages/${visiblePages[0].id}?v=${chapter.version}`}
                      alt={"Página " + (spreadStart + 1)}
                      draggable={false}
                      className="max-h-[75dvh] w-auto max-w-full justify-self-end object-contain"
                    />
                    <img
                      key={visiblePages[1].id + ":" + chapter.version}
                      src={`/api/studio/pages/${visiblePages[1].id}?v=${chapter.version}`}
                      alt={"Página " + (spreadStart + 2)}
                      draggable={false}
                      className="max-h-[75dvh] w-auto max-w-full justify-self-start object-contain"
                    />
                  </div>
                ) : (
                  <img
                    key={visiblePages[0].id + ":" + chapter.version}
                    src={`/api/studio/pages/${visiblePages[0].id}?v=${chapter.version}`}
                    alt={"Página " + (spreadStart + 1)}
                    draggable={false}
                    className="max-h-[75dvh] w-auto max-w-full rounded-[8px] object-contain"
                  />
                )}
              </div>
              <div className="flex w-full flex-wrap items-center justify-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={goPrev}
                  disabled={!canPrev}
                  className="inline-flex min-h-11 items-center gap-1 rounded-[10px] border border-white/15 bg-[#171620] px-4 text-[13px] font-medium text-white transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c5a6ff]"
                >
                  <ChevronLeft size={18} aria-hidden="true" />
                  <span>Anterior</span>
                </button>
                <span
                  aria-live="polite"
                  className="min-w-[140px] text-center text-[13px] font-medium text-[#e4e1ea]"
                >
                  {pageLabel}
                </span>
                <button
                  type="button"
                  onClick={goNext}
                  disabled={!canNext}
                  className="inline-flex min-h-11 items-center gap-1 rounded-[10px] border border-white/15 bg-[#171620] px-4 text-[13px] font-medium text-white transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c5a6ff]"
                >
                  <span>Siguiente</span>
                  <ChevronRight size={18} aria-hidden="true" />
                </button>
              </div>
            </>
          )}
        </div>
      ) : (
        <div className={`pub-grid${compactView ? " !grid-cols-1" : ""}`}>
          {pages.map((p, i) => (
            <article
              key={p.id + ":" + chapter.version}
              className={`${draggingPageIndex === i ? "is-dragging" : ""}${
                dragOverPageIndex === i ? " is-drag-over" : ""
              }${replaceDropId === p.id ? " is-replace-drop" : ""}${
                selectedSet.has(p.id) ? " ring-2 ring-accent" : ""
              }`.trim()}
              draggable={editable}
              onDragStart={(e) => {
                drag.current = i;
                setReplaceDropId(null);
                setDraggingPageIndex(i);
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", String(i));
              }}
              onDragEnd={() => {
                drag.current = -1;
                setDraggingPageIndex(null);
                setDragOverPageIndex(null);
                setReplaceDropId(null);
              }}
              onDragOver={(e) => {
                if (!editable) return;
                if (drag.current !== -1) {
                  e.preventDefault();
                  setReplaceDropId(null);
                  if (drag.current !== i) {
                    setDragOverPageIndex(i);
                  }
                } else if (
                  !draftPages &&
                  progress === null &&
                  Array.from(e.dataTransfer.types).includes("Files")
                ) {
                  e.preventDefault();
                  e.stopPropagation();
                  e.dataTransfer.dropEffect = "copy";
                  setReplaceDropId(p.id);
                }
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                  setDragOverPageIndex((current) =>
                    current === i ? null : current,
                  );
                  setReplaceDropId((current) =>
                    current === p.id ? null : current,
                  );
                }
              }}
              onPaste={(e) => {
                if (!editable || draftPages || progress !== null) return;
                const file = extractImageFromDataTransfer(e.clipboardData);
                if (!file) return;
                e.preventDefault();
                e.stopPropagation();
                if (!isSupportedReplaceImage(file)) {
                  sileo.warning({
                    title:
                      "Pega una imagen JPG, PNG o WebP para reemplazar esta página.",
                  });
                  return;
                }
                upload([file], p.id);
              }}
              onDrop={(e) => {
                if (editable && drag.current !== -1) {
                  e.preventDefault();
                  move(drag.current, i);
                } else if (
                  editable &&
                  !draftPages &&
                  progress === null &&
                  e.dataTransfer.files?.length
                ) {
                  e.preventDefault();
                  e.stopPropagation();
                  const file = e.dataTransfer.files[0];
                  if (!isSupportedReplaceImage(file)) {
                    sileo.warning({
                      title:
                        "Arrastra una imagen JPG, PNG o WebP para reemplazar esta página.",
                    });
                  } else {
                    upload([file], p.id);
                  }
                }
                drag.current = -1;
                setDraggingPageIndex(null);
                setDragOverPageIndex(null);
                setReplaceDropId(null);
              }}
            >
              {replaceDropId === p.id && (
                <div className="pub-replace-drop-overlay" aria-hidden="true">
                  <span>Suelta aquí para reemplazar Pág. {i + 1}</span>
                </div>
              )}
              <button
                type="button"
                className="block w-full cursor-zoom-in border-0 bg-transparent p-0 focus-visible:outline-2 focus-visible:outline-accent"
                aria-label={`Ampliar página ${i + 1}${p.originalName ? ` (${p.originalName})` : ""}`}
                onClick={() => setLightboxIndex(i)}
              >
                <img
                  key={p.id + ":" + (chapter?.version ?? 0)}
                  draggable={false}
                  src={`/api/studio/pages/${p.id}/thumb?v=${chapter?.version ?? 0}`}
                  alt={"Miniatura de página " + (i + 1)}
                  loading="lazy"
                />
              </button>
              <span className="pub-page-number">{i + 1}</span>
              {p.originalName && (
                <span
                  className="mb-1 block w-full truncate text-center text-[11px] text-[#b4aec4]"
                  title={p.originalName}
                >
                  {p.originalName}
                </span>
              )}
              {editable && pages.length > 1 && (
                <button
                  type="button"
                  className="mb-1 flex min-h-9 w-full items-center justify-center gap-1.5 rounded-[8px] border border-white/15 bg-[#1b1a23] px-2 text-[12px]"
                  aria-pressed={selectedSet.has(p.id)}
                  aria-label={
                    selectedSet.has(p.id)
                      ? `Quitar página ${i + 1} de la selección`
                      : `Seleccionar página ${i + 1}`
                  }
                  onClick={() => toggleSelected(p.id)}
                >
                  {selectedSet.has(p.id) ? (
                    <CheckSquare size={14} className="text-accent" />
                  ) : (
                    <Square size={14} />
                  )}
                  {selectedSet.has(p.id) ? "Seleccionada" : "Seleccionar"}
                </button>
              )}
              {p.warning && (
                <div className="grid gap-1">
                  <p className="page-warning">{p.warning}</p>
                  <button
                    type="button"
                    className="pub-ghost min-h-8 justify-self-start px-2 text-[12px]"
                    onClick={() => void model.dismissPageWarning(p.id, chapter?.id)}
                  >
                    Descartar aviso
                  </button>
                </div>
              )}
              {editable && (
                <>
                  <div>
                    <button
                      type="button"
                      disabled={!i}
                      aria-label={"Mover página " + (i + 1) + " arriba"}
                      onClick={() => move(i, i - 1)}
                    >
                      <ArrowUp size={16} />
                    </button>
                    <button
                      type="button"
                      disabled={i === pages.length - 1}
                      aria-label={"Mover página " + (i + 1) + " abajo"}
                      onClick={() => move(i, i + 1)}
                    >
                      <ArrowDown size={16} />
                    </button>
                    <button
                      type="button"
                      disabled={pages.length === 1}
                      aria-label={"Eliminar página " + (i + 1)}
                      onClick={() => {
                        setUndoPages(pages);
                        setDraftPages(pages.filter((page) => page.id !== p.id));
                      }}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                  <label className="pub-goto">
                    Mover a
                    <select
                      aria-label={"Posición de página " + (i + 1)}
                      value={i + 1}
                      onChange={(e) => move(i, Number(e.target.value) - 1)}
                    >
                      {pages.map((_, j) => (
                        <option key={j}>{j + 1}</option>
                      ))}
                    </select>
                  </label>
                  <div className="flex flex-wrap items-center justify-center gap-1.5">
                    <button
                      type="button"
                      className="pub-replace"
                      disabled={!!draftPages || progress !== null}
                      onClick={(e) => {
                        const input = e.currentTarget.parentElement?.querySelector(
                          'input[type="file"]',
                        );
                        if (input instanceof HTMLInputElement) input.click();
                      }}
                    >
                      Reemplazar
                    </button>
                    <button
                      type="button"
                      className="pub-replace inline-flex items-center gap-1"
                      disabled={
                        !!draftPages ||
                        progress !== null ||
                        pastingPageId !== null
                      }
                      title="Pegar imagen desde el portapapeles (Ctrl+V)"
                      onClick={() => void handlePasteReplace(p.id)}
                    >
                      <ClipboardPaste size={13} aria-hidden="true" />
                      {pastingPageId === p.id ? "Pegando…" : "Pegar"}
                    </button>
                    <input
                      type="file"
                      aria-label={"Reemplazar página " + (i + 1)}
                      hidden
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(e) => {
                        upload(e.target.files, p.id);
                        e.target.value = "";
                      }}
                    />
                  </div>
                </>
              )}
            </article>
          ))}
        </div>
      )}{" "}
    </>
  );
}
