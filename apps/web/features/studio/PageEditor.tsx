import {
  ArrowDown,
  ArrowUp,
  Eye,
  FileUp,
  LoaderCircle,
  RotateCcw,
  Send,
  Trash2,
  Undo2,
  Upload,
} from "lucide-react";
import { stateLabel, formatPagesCount } from "./presentation";
import { type PublisherModel } from "./useStudio";

export function PageEditor({ model }: { model: PublisherModel }) {
  const {
    progress,
    preview,
    setPreview,
    undoPages,
    setUndoPages,
    setConfirm,
    setWithdrawTarget,
    draftPages,
    setDraftPages,
    chapterUploadDrag,
    setChapterUploadDrag,
    draggingPageIndex,
    setDraggingPageIndex,
    dragOverPageIndex,
    setDragOverPageIndex,
    drag,
    input,
    work,
    chapter,
    action,
    upload,
    retry,
    correct,
    savePages,
    move,
    pages,
    editable,
    canPublish,
    chapterLiveStatus,
  } = model;
  if (!work || !chapter) return null;
  return (
    <>
      <div className="pub-title">
        <div>
          <span className="pub-kicker">
            {work.title} · CAPÍTULO {chapter.number}
          </span>
          <h2>{chapter.title || "Capítulo " + chapter.number}</h2>
          <div className="pub-chapter-title-badges flex flex-wrap items-center gap-2">
            {chapterLiveStatus && (
              <span className={`pub-live-pill is-${chapterLiveStatus.tone}`}>
                {(chapterLiveStatus.tone === "queued" ||
                  chapterLiveStatus.tone === "processing") && (
                  <LoaderCircle
                    size={12}
                    className="pub-spin"
                    aria-hidden="true"
                  />
                )}
                {chapterLiveStatus.label}
              </span>
            )}
            <span className="pub-status">
              {stateLabel[chapter.revisionStatus] ?? chapter.revisionStatus}
              {chapter.currentRevisionId &&
              chapter.currentRevisionId !== chapter.revisionId
                ? " · Corrección"
                : ""}
            </span>
            <span className="pub-muted-sm">
              {formatPagesCount(pages.length)}
            </span>
          </div>
        </div>
        <div className="pub-actions">
          {!!pages.length && (
            <button
              type="button"
              className="pub-secondary"
              onClick={() => setPreview(!preview)}
            >
              <Eye size={17} />
              {preview ? "Editar" : "Previsualizar"}
            </button>
          )}
          {chapter.currentRevisionId === chapter.revisionId &&
            work.status !== "WITHDRAWN" && (
              <button
                type="button"
                className="pub-secondary"
                onClick={() => void correct()}
              >
                Crear corrección
              </button>
            )}
          {chapter.status === "PUBLISHED" && (
            <button
              type="button"
              className="pub-secondary danger"
              onClick={() => setWithdrawTarget({ kind: "chapter", chapter })}
            >
              Retirar
            </button>
          )}
          {editable && (
            <button
              type="button"
              className="pub-primary"
              disabled={!canPublish}
              onClick={() => setConfirm(true)}
            >
              <Send size={17} />
              Publicar
            </button>
          )}
        </div>
      </div>
      {["DRAFT", "FAILED"].includes(chapter.revisionStatus) &&
        work.status !== "WITHDRAWN" && (
          <div
            className={`pub-upload${chapterUploadDrag ? " is-drag-over" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              if (progress === null) setChapterUploadDrag(true);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                setChapterUploadDrag(false);
              }
            }}
            onDrop={(e) => {
              e.preventDefault();
              setChapterUploadDrag(false);
              if (progress !== null) return;
              if (e.dataTransfer.files?.length) {
                upload(e.dataTransfer.files);
              }
            }}
          >
            <div>
              <FileUp />
              <div>
                <strong>Importar páginas</strong>
                <p>
                  {chapterUploadDrag
                    ? "Suelta aquí el PDF, las imágenes o el archivo .cbz / .zip para subirlos."
                    : "Arrastra un PDF, un archivo .cbz / .zip o imágenes JPG, PNG o WebP, o elígelos desde tu equipo. Máximo 150 MB, 15 MB por imagen y 200 páginas."}
                </p>
              </div>
            </div>
            <button
              type="button"
              className="pub-secondary"
              disabled={progress !== null}
              onClick={() => input.current?.click()}
            >
              <Upload size={17} />
              Elegir archivos
            </button>
            <input
              ref={input}
              hidden
              type="file"
              multiple
              accept=".pdf,.cbz,.zip,image/jpeg,image/png,image/webp"
              onChange={(e) => {
                upload(e.target.files);
                e.target.value = "";
              }}
            />
          </div>
        )}
      {progress !== null && (
        <div className="pub-progress">
          <progress max="100" value={progress} />
          <span>{progress}%</span>
        </div>
      )}
      {chapter.job && chapter.job.status !== "SUCCEEDED" && (
        <div className="pub-job" role="status">
          {chapter.job.status === "FAILED" ? (
            <>
              No se pudo procesar el archivo.{" "}
              {chapter.job.errorCode === "REVOKED"
                ? "Se retiró el permiso de publicación."
                : "Comprueba el formato y vuelve a intentarlo."}
              {chapter.revisionStatus === "FAILED" && (
                <button type="button" onClick={() => void retry()}>
                  <RotateCcw size={15} />
                  Reintentar
                </button>
              )}
            </>
          ) : (
            <>
              <LoaderCircle size={17} className="pub-spin" />
              {chapter.job.status === "QUEUED"
                ? "En cola de procesamiento"
                : "Procesando páginas"}
            </>
          )}
        </div>
      )}
      {!!pages.length && (
        <div className="pub-pages-head">
          <div>
            <h3>{preview ? "Vista previa" : "Orden de lectura"}</h3>
            <span>
              {formatPagesCount(pages.length)}
              {editable ? " · Arrastra o usa las flechas" : ""}
            </span>
          </div>
          {undoPages && (
            <button
              type="button"
              className="pub-secondary"
              onClick={() => {
                setDraftPages(undoPages);
                setUndoPages(null);
              }}
            >
              <Undo2 size={16} />
              Deshacer
            </button>
          )}
          {draftPages && (
            <button
              type="button"
              className="pub-primary"
              onClick={() => void action(() => savePages(draftPages))}
            >
              Guardar orden
            </button>
          )}
        </div>
      )}
      {preview ? (
        <div className="pub-preview">
          {pages.map((p, i) => (
            <img
              key={p.id + ":" + chapter.version}
              src={"/api/studio/pages/" + p.id}
              alt={"Página " + (i + 1)}
              loading="lazy"
            />
          ))}
        </div>
      ) : (
        <div className="pub-grid">
          {pages.map((p, i) => (
            <article
              key={p.id + ":" + chapter.version}
              className={`${draggingPageIndex === i ? "is-dragging" : ""}${
                dragOverPageIndex === i ? " is-drag-over" : ""
              }`.trim()}
              draggable={editable}
              onDragStart={(e) => {
                drag.current = i;
                setDraggingPageIndex(i);
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", String(i));
              }}
              onDragEnd={() => {
                drag.current = -1;
                setDraggingPageIndex(null);
                setDragOverPageIndex(null);
              }}
              onDragOver={(e) => {
                if (!editable) return;
                e.preventDefault();
                if (drag.current !== -1 && drag.current !== i) {
                  setDragOverPageIndex(i);
                } else if (
                  drag.current === -1 &&
                  !draftPages &&
                  progress === null &&
                  Array.from(e.dataTransfer.types).includes("Files")
                ) {
                  setDragOverPageIndex(i);
                }
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                  setDragOverPageIndex((current) =>
                    current === i ? null : current,
                  );
                }
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (editable && drag.current !== -1) {
                  move(drag.current, i);
                } else if (
                  editable &&
                  !draftPages &&
                  progress === null &&
                  e.dataTransfer.files?.length
                ) {
                  upload(e.dataTransfer.files, p.id);
                }
                drag.current = -1;
                setDraggingPageIndex(null);
                setDragOverPageIndex(null);
              }}
            >
              <img
                draggable={false}
                src={"/api/studio/pages/" + p.id + "/thumb"}
                alt={"Miniatura de página " + (i + 1)}
                loading="lazy"
              />
              <span className="pub-page-number">{i + 1}</span>
              {p.warning && <p className="page-warning">{p.warning}</p>}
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
                  <button
                    type="button"
                    className="pub-replace"
                    disabled={!!draftPages || progress !== null}
                    onClick={(e) =>
                      e.currentTarget.nextElementSibling instanceof
                        HTMLInputElement &&
                      e.currentTarget.nextElementSibling.click()
                    }
                  >
                    Reemplazar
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
                </>
              )}
            </article>
          ))}
        </div>
      )}
      <div className="pub-footer">
        <span>
          {chapter.pages.length
            ? `${formatPagesCount(chapter.pages.length)} listas para revisar`
            : "Importa páginas para habilitar la publicación"}
        </span>
        {chapter.status === "PUBLISHED" && (
          <a className="pub-secondary" href={`#publicado/${chapter.id}`}>
            Abrir publicación
          </a>
        )}
      </div>
    </>
  );
}
