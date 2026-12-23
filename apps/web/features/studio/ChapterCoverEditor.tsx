import { useState } from "react";
import {
  ClipboardPaste,
  Image as ImageIcon,
  ImagePlus,
  LoaderCircle,
} from "lucide-react";
import { sileo } from "sileo";
import {
  extractImageFromDataTransfer,
  readImageFromClipboard,
} from "./clipboardCover";
import { type PublisherModel } from "./useStudio";

export function ChapterCoverEditor({ model }: { model: PublisherModel }) {
  const [dragOver, setDragOver] = useState(false);
  const [pasting, setPasting] = useState(false);
  const {
    work,
    chapter,
    chapterCoverSrc,
    workCoverSrc,
    uploadingChapterCover,
    chapterCoverInput,
    handleUpdateChapterCover,
    handleRemoveChapterCover,
  } = model;
  const displayedChapterCover = chapterCoverSrc ?? workCoverSrc;
  if (!chapter || !work) return null;
  const disabled = work.status === "WITHDRAWN" || uploadingChapterCover;

  async function handlePasteClick() {
    if (disabled || pasting) return;
    setPasting(true);
    try {
      const { file, error } = await readImageFromClipboard();
      if (file) {
        void handleUpdateChapterCover(file);
      } else if (error) {
        sileo.warning({ title: error });
      }
    } finally {
      setPasting(false);
    }
  }

  return (
    <div
      className={`pub-chapter-cover-card${dragOver ? " is-drag-over" : ""}`}
      tabIndex={0}
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setDragOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
          setDragOver(false);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        if (disabled) return;
        const file = extractImageFromDataTransfer(e.dataTransfer);
        if (file) {
          void handleUpdateChapterCover(file);
        } else {
          sileo.warning({
            title: "Arrastra una imagen JPG, PNG o WebP para la portada.",
          });
        }
      }}
      onPaste={(e) => {
        if (disabled) return;
        const file = extractImageFromDataTransfer(e.clipboardData);
        if (file) {
          e.preventDefault();
          void handleUpdateChapterCover(file);
        }
      }}
    >
      <div className="pub-chapter-cover-thumb">
        {displayedChapterCover ? (
          <img
            src={displayedChapterCover}
            alt={`Portada del capítulo ${chapter.number}`}
          />
        ) : (
          <ImageIcon size={20} aria-hidden="true" />
        )}
      </div>
      <div className="pub-chapter-cover-copy">
        <strong>Portada del capítulo</strong>
        <p>
          {dragOver
            ? "Suelta la imagen aquí para actualizar la portada."
            : `${
                chapter.coverUrl
                  ? "Este capítulo tiene su propia portada."
                  : "Sin portada propia: se usa la portada de la obra."
              } Arrastra una imagen o pégala con Ctrl+V.`}
        </p>
        <div className="pub-chapter-cover-actions">
          <button
            type="button"
            className="pub-secondary pub-btn-sm"
            disabled={disabled}
            onClick={() => chapterCoverInput.current?.click()}
          >
            {uploadingChapterCover ? (
              <LoaderCircle size={15} className="pub-spin" aria-hidden="true" />
            ) : (
              <ImagePlus size={15} aria-hidden="true" />
            )}
            {uploadingChapterCover
              ? "Subiendo…"
              : chapter.coverUrl
                ? "Cambiar portada"
                : "Subir portada"}
          </button>
          <button
            type="button"
            className="pub-secondary pub-btn-sm"
            disabled={disabled || pasting}
            onClick={() => void handlePasteClick()}
          >
            <ClipboardPaste size={15} aria-hidden="true" />
            Pegar
          </button>
          {chapter.coverUrl && (
            <button
              type="button"
              className="pub-secondary danger pub-btn-sm"
              disabled={disabled}
              onClick={() => void handleRemoveChapterCover()}
            >
              Quitar portada
            </button>
          )}
          <input
            ref={chapterCoverInput}
            hidden
            type="file"
            accept="image/jpeg,image/png,image/webp"
            aria-label="Seleccionar portada del capítulo"
            onChange={(e) => {
              const file = e.target.files?.[0] ?? null;
              e.target.value = "";
              if (file) void handleUpdateChapterCover(file);
            }}
          />
        </div>
      </div>
    </div>
  );
}
