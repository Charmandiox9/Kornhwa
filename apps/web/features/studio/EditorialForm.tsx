import { useState } from "react";
import {
  ClipboardPaste,
  ImagePlus,
  LoaderCircle,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { sileo } from "sileo";
import {
  extractImageFromDataTransfer,
  readImageFromClipboard,
} from "./clipboardCover";
import {
  stateLabel,
  EDITABLE_WORK_STATUS_OPTIONS,
  DEMOGRAPHY_OPTIONS,
  CATEGORY_OPTIONS,
  CONTENT_RATING_OPTIONS,
} from "./presentation";
import { type PublisherModel } from "./useStudio";

export function EditorialForm({ model }: { model: PublisherModel }) {
  const {
    error,
    form,
    editingWork,
    savingForm,
    modalCoverPreview,
    modalCoverDrag,
    setModalCoverDrag,
    modalCoverInput,
    closeFormModal,
    selectModalCover,
    submitWorkForm,
    createChapter,
    modalDisplayedCover,
  } = model;
  const [pastingCover, setPastingCover] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  if (!form) return null;

  async function handlePasteModalCover() {
    if (pastingCover) return;
    setPastingCover(true);
    try {
      const { file, error } = await readImageFromClipboard();
      if (file) {
        selectModalCover(file);
      } else if (error) {
        sileo.warning({ title: error });
      }
    } finally {
      setPastingCover(false);
    }
  }

  return (
    <div className="pub-modal-backdrop">
      <form
        key={
          form === "edit-work" && editingWork
            ? `edit-work-${editingWork.id}`
            : form
        }
        className={`pub-modal pub-form${
          form === "create-work" || form === "edit-work"
            ? " pub-modal-work"
            : ""
        }`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="pub-modal-title"
        onSubmit={(e) =>
          void (form === "chapter" ? createChapter(e) : submitWorkForm(e))
        }
      >
        <div className="pub-modal-head">
          <h2 id="pub-modal-title">
            {form === "create-work"
              ? "Crear obra"
              : form === "edit-work"
                ? "Editar obra"
                : "Subir capítulo"}
          </h2>
          <button
            type="button"
            className="pub-modal-close"
            aria-label="Cerrar ventana"
            disabled={savingForm}
            onClick={closeFormModal}
          >
            <X size={18} />
          </button>
        </div>
        {error && (
          <p className="pub-form-error" role="alert">
            {error}
          </p>
        )}
        {form === "create-work" || form === "edit-work" ? (
          <div className="pub-form-scroll">
            <div
              className={`pub-cover-drop${
                modalCoverDrag ? " is-drag-over" : ""
              }`}
              tabIndex={0}
              onDragOver={(e) => {
                e.preventDefault();
                setModalCoverDrag(true);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                  setModalCoverDrag(false);
                }
              }}
              onDrop={(e) => {
                e.preventDefault();
                setModalCoverDrag(false);
                const file = extractImageFromDataTransfer(e.dataTransfer);
                if (file) selectModalCover(file);
              }}
              onPaste={(e) => {
                const file = extractImageFromDataTransfer(e.clipboardData);
                if (file) {
                  e.preventDefault();
                  selectModalCover(file);
                }
              }}
            >
              <div className="pub-cover-thumb pub-cover-thumb-sm">
                {modalDisplayedCover ? (
                  <img
                    src={modalDisplayedCover}
                    alt="Vista previa de la portada"
                  />
                ) : (
                  <div className="pub-cover-placeholder">
                    <ImagePlus size={22} aria-hidden="true" />
                    <span>Portada</span>
                  </div>
                )}
              </div>
              <div className="pub-cover-drop-copy">
                <strong>
                  {form === "edit-work"
                    ? "Portada / Carátula"
                    : "Portada / Carátula (opcional)"}
                </strong>
                <p>
                  {modalCoverDrag
                    ? "Suelta la imagen aquí."
                    : "Arrastra, pega (Ctrl+V) o elige una imagen JPG, PNG o WebP."}
                </p>
                <div className="pub-cover-drop-actions flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="pub-secondary"
                    onClick={() => modalCoverInput.current?.click()}
                  >
                    <Upload size={15} />
                    {modalDisplayedCover ? "Cambiar portada" : "Elegir portada"}
                  </button>
                  <button
                    type="button"
                    className="pub-secondary"
                    disabled={pastingCover}
                    onClick={() => void handlePasteModalCover()}
                  >
                    <ClipboardPaste size={15} aria-hidden="true" />
                    Pegar
                  </button>
                  {modalCoverPreview && (
                    <button
                      type="button"
                      className="pub-secondary danger"
                      onClick={() => selectModalCover(null)}
                    >
                      <Trash2 size={15} />
                      {form === "edit-work" ? "Descartar" : "Quitar"}
                    </button>
                  )}
                </div>
                <input
                  ref={modalCoverInput}
                  hidden
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  aria-label="Seleccionar portada de la obra"
                  onChange={(e) => {
                    const file = e.target.files?.[0] ?? null;
                    e.target.value = "";
                    if (file) selectModalCover(file);
                  }}
                />
              </div>
            </div>

            <label>
              Título
              <input
                name="title"
                required
                maxLength={200}
                defaultValue={editingWork?.title ?? ""}
              />
            </label>

            <label>
              Nombres asociados / alternativos (separados por coma)
              <input
                name="aliases"
                placeholder="Ej. Título original, Romaji, Inglés"
                defaultValue={editingWork?.aliases?.join(", ") ?? ""}
              />
            </label>

            <div className="pub-form-row">
              <label>
                Autoría
                <input
                  name="author"
                  required
                  maxLength={200}
                  defaultValue={editingWork?.author ?? ""}
                />
              </label>
              <label>
                Ilustrador / Artista
                <input
                  name="artist"
                  maxLength={200}
                  defaultValue={editingWork?.artist ?? ""}
                />
              </label>
            </div>

            <div className="pub-form-row">
              <label>
                Formato
                <select
                  name="type"
                  defaultValue={editingWork?.type ?? "MANHWA"}
                >
                  <option value="MANHWA">Manhwa</option>
                  <option value="MANGA">Manga</option>
                  <option value="MANHUA">Manhua</option>
                  <option value="COMIC">Cómic</option>
                </select>
              </label>
              <label>
                Demografía
                <select
                  name="demography"
                  defaultValue={editingWork?.demography ?? ""}
                >
                  <option value="">Sin especificar</option>
                  {DEMOGRAPHY_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                  {editingWork?.demography &&
                    !(DEMOGRAPHY_OPTIONS as readonly string[]).includes(
                      editingWork.demography,
                    ) && (
                      <option value={editingWork.demography}>
                        {editingWork.demography}
                      </option>
                    )}
                </select>
              </label>
            </div>

            <div className="pub-form-row">
              <label>
                Categoría
                <select
                  name="category"
                  defaultValue={editingWork?.category ?? ""}
                >
                  <option value="">Sin especificar</option>
                  {CATEGORY_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                  {editingWork?.category &&
                    !(CATEGORY_OPTIONS as readonly string[]).includes(
                      editingWork.category,
                    ) && (
                      <option value={editingWork.category}>
                        {editingWork.category}
                      </option>
                    )}
                </select>
              </label>
              <label>
                Clasificación
                <select
                  name="contentRating"
                  defaultValue={editingWork?.contentRating ?? ""}
                >
                  <option value="">Sin especificar</option>
                  {CONTENT_RATING_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                  {editingWork?.contentRating &&
                    !(CONTENT_RATING_OPTIONS as readonly string[]).includes(
                      editingWork.contentRating,
                    ) && (
                      <option value={editingWork.contentRating}>
                        {editingWork.contentRating}
                      </option>
                    )}
                </select>
              </label>
            </div>

            <div className="pub-form-row">
              <label>
                Año de publicación
                <input
                  name="releaseYear"
                  type="number"
                  min={1900}
                  max={2100}
                  inputMode="numeric"
                  placeholder="Ej. 2025"
                  defaultValue={editingWork?.releaseYear ?? ""}
                />
              </label>
              <label>
                Géneros (separados por coma)
                <input
                  name="genres"
                  placeholder="Acción, Fantasía, Drama"
                  defaultValue={editingWork?.genres?.join(", ") ?? ""}
                />
              </label>
            </div>

            {form === "edit-work" && editingWork && (
              <label>
                Estado de la obra
                <select name="status" defaultValue={editingWork.status}>
                  {EDITABLE_WORK_STATUS_OPTIONS.map((st) => (
                    <option key={st} value={st}>
                      {stateLabel[st] ?? st}
                    </option>
                  ))}
                  {editingWork.status === "WITHDRAWN" && (
                    <option value="WITHDRAWN">Retirado</option>
                  )}
                </select>
              </label>
            )}

            <label>
              Sinopsis
              <textarea
                name="synopsis"
                rows={4}
                maxLength={10000}
                defaultValue={editingWork?.synopsis ?? ""}
              />
            </label>

            <label className="pub-checkbox">
              <input
                name="downloadsEnabled"
                type="checkbox"
                defaultChecked={editingWork?.downloadsEnabled ?? false}
              />
              <span>Permitir descargas</span>
            </label>
          </div>
        ) : (
          <>
            <label>
              Número
              <input name="number" required inputMode="decimal" />
            </label>
            <label>
              Título (opcional)
              <input name="title" />
            </label>
          </>
        )}
        {form === "edit-work" && editingWork && (
          <div className="mt-2 rounded-[10px] border border-[#f43f5e]/35 bg-[#f43f5e]/10 p-3">
            {!confirmDelete ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <strong className="block text-[13px] text-[#fecdd3]">
                    Eliminar obra
                  </strong>
                  <span className="text-[12px] text-[#fda4af]">
                    Borra la obra, todos sus capítulos ({editingWork.chapters.length}) e imágenes del almacenamiento.
                  </span>
                </div>
                <button
                  type="button"
                  className="pub-secondary danger"
                  disabled={savingForm || model.deletingWork}
                  onClick={() => setConfirmDelete(true)}
                >
                  Eliminar obra
                </button>
              </div>
            ) : (
              <div className="grid gap-2">
                <p className="m-0 text-[13px] text-[#ffe4e6]">
                  ¿Confirmas eliminar definitivamente{" "}
                  <strong>{editingWork.title}</strong>, sus{" "}
                  {editingWork.chapters.length} capítulo(s) y todas sus imágenes?
                  Esta acción no se puede deshacer.
                </p>
                <div className="flex flex-wrap justify-end gap-2">
                  <button
                    type="button"
                    className="pub-secondary"
                    disabled={model.deletingWork}
                    onClick={() => setConfirmDelete(false)}
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    className="pub-secondary danger"
                    disabled={model.deletingWork}
                    onClick={() => void model.deleteWork(editingWork.id)}
                  >
                    {model.deletingWork ? (
                      <>
                        <LoaderCircle size={15} className="pub-spin" />
                        Eliminando…
                      </>
                    ) : (
                      "Eliminar definitivamente"
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
        <div className="pub-modal-actions">
          <button
            type="button"
            className="pub-secondary"
            disabled={savingForm}
            onClick={closeFormModal}
          >
            Cancelar
          </button>
          <button type="submit" className="pub-primary" disabled={savingForm}>
            {savingForm ? (
              <>
                <LoaderCircle size={16} className="pub-spin" />
                Guardando…
              </>
            ) : form === "edit-work" ? (
              "Guardar cambios"
            ) : (
              "Guardar"
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
