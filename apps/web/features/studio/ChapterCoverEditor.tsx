import { Image as ImageIcon, ImagePlus, LoaderCircle } from "lucide-react";
import { type PublisherModel } from "./useStudio";

export function ChapterCoverEditor({ model }: { model: PublisherModel }) {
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
  return (
    <div className="pub-chapter-cover-card">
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
          {chapter.coverUrl
            ? "Este capítulo tiene su propia portada."
            : "Sin portada propia: se usa la portada de la obra."}
        </p>
        <div className="pub-chapter-cover-actions">
          <button
            type="button"
            className="pub-secondary pub-btn-sm"
            disabled={work.status === "WITHDRAWN" || uploadingChapterCover}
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
          {chapter.coverUrl && (
            <button
              type="button"
              className="pub-secondary danger pub-btn-sm"
              disabled={work.status === "WITHDRAWN" || uploadingChapterCover}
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
