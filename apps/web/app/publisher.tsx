"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Eye,
  FileUp,
  Image as ImageIcon,
  ImagePlus,
  LoaderCircle,
  Plus,
  RotateCcw,
  Send,
  Trash2,
  Undo2,
  Upload,
  X,
} from "lucide-react";
import "./publisher.css";

type Page = { id: string; position: number; warning?: string };
type Job = { id: string; status: string; errorCode: string | null } | null;
type Chapter = {
  id: string;
  number: string;
  title: string | null;
  status: string;
  currentRevisionId: string | null;
  revisionId: string | null;
  revisionStatus: string;
  version: number;
  pages: Page[];
  job: Job;
};
type Work = {
  id: string;
  title: string;
  synopsis: string;
  author: string | null;
  artist?: string | null;
  demography?: string | null;
  category?: string | null;
  contentRating?: string | null;
  releaseYear?: number | null;
  aliases?: string[];
  coverUrl?: string | null;
  type: string;
  status: string;
  downloadsEnabled: boolean;
  genres: string[];
  chapters: Chapter[];
};
const stateLabel: Record<string, string> = {
  DRAFT: "Borrador",
  ONGOING: "En curso",
  COMPLETED: "Terminado",
  HIATUS: "En pausa",
  CANCELLED: "Cancelado",
  PROCESSING: "Procesando",
  READY: "Listo para revisar",
  PUBLISHED: "Publicado",
  WITHDRAWN: "Retirado",
  FAILED: "Fallido",
  QUEUED: "En espera",
  RUNNING: "Procesando",
  SUCCEEDED: "Completado",
};
const workTypeLabel: Record<string, string> = {
  MANHWA: "Manhwa",
  MANGA: "Manga",
  MANHUA: "Manhua",
  COMIC: "Cómic",
};
const DEMOGRAPHY_OPTIONS = [
  "Shonen",
  "Seinen",
  "Shojo",
  "Josei",
  "Kodomo",
] as const;
const CATEGORY_OPTIONS = [
  "Webtoon",
  "Serie original",
  "Adaptación",
  "One-shot",
  "Antología",
] as const;
const CONTENT_RATING_OPTIONS = [
  "Todo público",
  "Adolescente",
  "Maduro +16",
  "Adulto +18",
] as const;
const COVER_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

function isSupportedCoverFile(file: File): boolean {
  if (file.type) return COVER_MIME_TYPES.has(file.type);
  return /\.(jpe?g|png|webp)$/i.test(file.name);
}

function appendCacheBust(url: string, version?: number): string {
  if (!version) return url;
  return `${url}${url.includes("?") ? "&" : "?"}v=${version}`;
}
const headers = { "X-Kornhwa": "studio" };
const terminal = ["SUCCEEDED", "FAILED"];

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`/api/studio${path}`, {
    ...init,
    headers: {
      ...headers,
      ...(init.body instanceof FormData
        ? {}
        : { "Content-Type": "application/json" }),
      ...init.headers,
    },
    cache: "no-store",
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(data.message || "No se pudo completar la operación.");
  return data as T;
}

export default function Publisher({
  initialWorkId,
  initialAction,
}: {
  initialWorkId?: string;
  initialAction?: string;
} = {}) {
  const [works, setWorks] = useState<Work[]>([]),
    [workId, setWorkId] = useState(initialWorkId || ""),
    [chapterId, setChapterId] = useState(""),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [progress, setProgress] = useState<number | null>(null),
    [preview, setPreview] = useState(false),
    [undoPages, setUndoPages] = useState<Page[] | null>(null),
    [confirm, setConfirm] = useState(false),
    [withdrawConfirm, setWithdrawConfirm] = useState(false),
    [form, setForm] = useState<"work" | "chapter" | null>(null),
    [savingForm, setSavingForm] = useState(false),
    [draftPages, setDraftPages] = useState<Page[] | null>(null),
    [createCoverFile, setCreateCoverFile] = useState<File | null>(null),
    [createCoverPreview, setCreateCoverPreview] = useState<string | null>(null),
    [createCoverDrag, setCreateCoverDrag] = useState(false),
    [workCoverDrag, setWorkCoverDrag] = useState(false),
    [uploadingCover, setUploadingCover] = useState(false),
    [coverBust, setCoverBust] = useState<Record<string, number>>({}),
    [chapterUploadDrag, setChapterUploadDrag] = useState(false),
    [draggingPageIndex, setDraggingPageIndex] = useState<number | null>(null),
    [dragOverPageIndex, setDragOverPageIndex] = useState<number | null>(null);
  const appliedInitialRef = useRef(false);
  useEffect(() => {
    if (appliedInitialRef.current || !initialWorkId || !works.length) return;
    if (works.some((w) => w.id === initialWorkId)) {
      setWorkId(initialWorkId);
      if (initialAction === "nuevo-capitulo") setForm("chapter");
      appliedInitialRef.current = true;
    }
  }, [initialWorkId, initialAction, works]);
  const drag = useRef(-1),
    input = useRef<HTMLInputElement>(null),
    createCoverInput = useRef<HTMLInputElement>(null),
    workCoverInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    setPreview(false);
    setDraftPages(null);
    setUndoPages(null);
    setChapterUploadDrag(false);
    setWorkCoverDrag(false);
    setDraggingPageIndex(null);
    setDragOverPageIndex(null);
    setError("");
  }, [workId, chapterId]);
  useEffect(() => {
    return () => {
      if (createCoverPreview) URL.revokeObjectURL(createCoverPreview);
    };
  }, [createCoverPreview]);
  useEffect(() => {
    if (!form && !confirm && !withdrawConfirm) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (form && !savingForm) {
        setForm(null);
        setCreateCoverFile(null);
        setCreateCoverPreview(null);
        setCreateCoverDrag(false);
      } else if (confirm) {
        setConfirm(false);
      } else if (withdrawConfirm) {
        setWithdrawConfirm(false);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [form, savingForm, confirm, withdrawConfirm]);
  const work = works.find((item) => item.id === workId) ?? null;
  const chapter = work?.chapters.find((item) => item.id === chapterId) ?? null;
  const refresh = useCallback(async () => {
    const data = await request<Work[]>("/works");
    setWorks(data);
    if (!workId && data[0]) setWorkId(data[0].id);
  }, [workId]);
  useEffect(() => {
    void refresh()
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, [refresh]);
  useEffect(() => {
    if (!chapterId || !chapter?.job || terminal.includes(chapter.job.status))
      return;
    const timer = window.setInterval(
      () =>
        void request<Chapter>(`/chapters/${chapterId}`)
          .then((fresh) => {
            setWorks((current) =>
              current.map((w) =>
                w.id === workId
                  ? {
                      ...w,
                      chapters: w.chapters.map((c) =>
                        c.id === chapterId ? fresh : c,
                      ),
                    }
                  : w,
              ),
            );
          })
          .catch((e: Error) => setError(e.message)),
      1800,
    );
    return () => window.clearInterval(timer);
  }, [chapterId, chapter?.job?.status, workId]);
  async function action(run: () => Promise<void>) {
    setError("");
    setNotice("");
    try {
      await run();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function closeFormModal() {
    if (savingForm) return;
    setForm(null);
    setCreateCoverFile(null);
    setCreateCoverPreview(null);
    setCreateCoverDrag(false);
  }
  function selectCreateCover(file: File | null) {
    if (!file) {
      setCreateCoverFile(null);
      setCreateCoverPreview(null);
      return;
    }
    if (!isSupportedCoverFile(file)) {
      setError("La portada debe ser una imagen JPG, PNG o WebP.");
      return;
    }
    setError("");
    setCreateCoverFile(file);
    setCreateCoverPreview(URL.createObjectURL(file));
  }
  async function uploadWorkCover(targetWorkId: string, file: File) {
    if (!isSupportedCoverFile(file)) {
      throw new Error("La portada debe ser una imagen JPG, PNG o WebP.");
    }
    const body = new FormData();
    body.append("file", file);
    const result = await request<{ coverUrl?: string | null }>(
      `/works/${encodeURIComponent(targetWorkId)}/cover`,
      { method: "POST", body },
    );
    const version = Date.now();
    setCoverBust((prev) => ({ ...prev, [targetWorkId]: version }));
    if (result?.coverUrl) {
      setWorks((current) =>
        current.map((item) =>
          item.id === targetWorkId
            ? { ...item, coverUrl: result.coverUrl }
            : item,
        ),
      );
    }
  }
  async function handleUpdateWorkCover(file: File | null) {
    if (!file || !work || work.status === "WITHDRAWN" || uploadingCover) return;
    setError("");
    setNotice("");
    setUploadingCover(true);
    try {
      await uploadWorkCover(work.id, file);
      await refresh();
      setNotice("Portada actualizada.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setUploadingCover(false);
    }
  }
  async function createWork(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingForm) return;
    const data = new FormData(event.currentTarget);
    const rawYear = String(data.get("releaseYear") ?? "").trim();
    const parsedYear = rawYear ? Number.parseInt(rawYear, 10) : null;
    if (
      rawYear &&
      (!/^\d{4}$/.test(rawYear) ||
        !Number.isInteger(parsedYear) ||
        parsedYear! < 1900 ||
        parsedYear! > 2100)
    ) {
      setError("El año de publicación debe ser un número entre 1900 y 2100.");
      return;
    }
    const artist = String(data.get("artist") ?? "").trim();
    const demography = String(data.get("demography") ?? "").trim();
    const category = String(data.get("category") ?? "").trim();
    const contentRating = String(data.get("contentRating") ?? "").trim();
    const aliases = String(data.get("aliases") ?? "")
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean);
    const genres = String(data.get("genres") ?? "")
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean);
    const pendingCover = createCoverFile;
    setSavingForm(true);
    try {
      await action(async () => {
        const result = await request<{ id: string }>("/works", {
          method: "POST",
          body: JSON.stringify({
            title: String(data.get("title") ?? "").trim(),
            aliases,
            author: String(data.get("author") ?? "").trim(),
            artist: artist || null,
            type: String(data.get("type") ?? "MANHWA"),
            demography: demography || null,
            category: category || null,
            contentRating: contentRating || null,
            releaseYear: parsedYear,
            genres,
            synopsis: String(data.get("synopsis") ?? "").trim(),
            downloadsEnabled: data.has("downloadsEnabled"),
          }),
        });
        let coverError = "";
        if (pendingCover) {
          try {
            await uploadWorkCover(result.id, pendingCover);
          } catch (err) {
            coverError = (err as Error).message;
          }
        }
        await refresh();
        setWorkId(result.id);
        setChapterId("");
        setForm(null);
        setCreateCoverFile(null);
        setCreateCoverPreview(null);
        setCreateCoverDrag(false);
        if (coverError) {
          setError(
            `Obra creada, pero no se pudo subir la portada: ${coverError}`,
          );
        } else {
          setNotice(
            pendingCover ? "Obra y portada creadas." : "Obra creada.",
          );
        }
      });
    } finally {
      setSavingForm(false);
    }
  }
  async function createChapter(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!work || savingForm) return;
    const data = new FormData(event.currentTarget);
    setSavingForm(true);
    try {
      await action(async () => {
        const c = await request<{ id: string }>(
          `/works/${work.id}/chapters`,
          {
            method: "POST",
            body: JSON.stringify({
              number: String(data.get("number")).trim(),
              title: String(data.get("title")).trim(),
            }),
          },
        );
        await refresh();
        setChapterId(c.id);
        setForm(null);
        setNotice("Borrador creado.");
      });
    } finally {
      setSavingForm(false);
    }
  }
  function updateChapter(next: Chapter) {
    setWorks((all) =>
      all.map((w) =>
        w.id === workId
          ? {
              ...w,
              chapters: w.chapters.map((c) => (c.id === next.id ? next : c)),
            }
          : w,
      ),
    );
  }
  function upload(files: FileList | null, replaceId?: string) {
    if (!files || !chapter) return;
    const selected = Array.from(files);
    if (!selected.length) return;
    const body = new FormData();
    selected.forEach((file) => body.append("files", file));
    const xhr = new XMLHttpRequest();
    setError("");
    setNotice("");
    setProgress(0);
    xhr.open(
      "POST",
      replaceId
        ? "/api/studio/pages/" +
            replaceId +
            "/replace?version=" +
            chapter.version
        : `/api/studio/chapters/${chapter.id}/import`,
    );
    xhr.setRequestHeader("X-Kornhwa", "studio");
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable)
        setProgress(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onload = () => {
      setProgress(null);
      try {
        const result = JSON.parse(xhr.responseText);
        if (xhr.status !== 202)
          throw new Error(result.message || "Falló la carga.");
        setNotice("");
        void request<Chapter>(`/chapters/${chapter.id}`)
          .then(updateChapter)
          .catch((e: Error) => setError(e.message));
      } catch (e) {
        setError((e as Error).message);
      }
    };
    xhr.onerror = () => {
      setProgress(null);
      setError("Se interrumpió la carga. Puedes volver a intentarlo.");
    };
    xhr.send(body);
  }
  async function retry() {
    if (!chapter) return;
    await action(async () => {
      await request(`/chapters/${chapter.id}/retry`, { method: "POST" });
      updateChapter(await request<Chapter>(`/chapters/${chapter.id}`));
    });
  }
  async function correct() {
    if (!chapter) return;
    await action(async () => {
      await request(`/chapters/${chapter.id}/revisions`, { method: "POST" });
      updateChapter(await request<Chapter>(`/chapters/${chapter.id}`));
      setNotice("Nueva revisión lista para corregir.");
    });
  }
  async function savePages(next: Page[]) {
    if (!chapter?.revisionId || !next.length) return;
    try {
      const result = await request<Chapter | { version: number }>(
        `/chapters/${chapter.id}/pages`,
        {
          method: "PUT",
          body: JSON.stringify({
            revisionId: chapter.revisionId,
            version: chapter.version,
            pageIds: next.map((p) => p.id),
          }),
        },
      );
      if ("pages" in result) updateChapter(result);
      else updateChapter({ ...chapter, pages: next, version: result.version });
      setDraftPages(null);
      setNotice("Orden guardado.");
      setUndoPages(null);
    } catch (e) {
      setDraftPages(null);
      setUndoPages(null);
      updateChapter(await request<Chapter>(`/chapters/${chapter.id}`));
      throw e;
    }
  }
  function move(from: number, to: number) {
    if (
      !chapter ||
      from < 0 ||
      from === to ||
      to < 0 ||
      from >= pages.length ||
      to >= pages.length
    )
      return;
    const base = draftPages ?? chapter.pages;
    const next = [...base];
    next.splice(to, 0, ...next.splice(from, 1));
    setUndoPages(base);
    setDraftPages(next);
  }
  async function publish() {
    if (!chapter?.revisionId) return;
    await action(async () => {
      setConfirm(false);
      await request(`/chapters/${chapter.id}/publish`, {
        method: "POST",
        body: JSON.stringify({
          revisionId: chapter.revisionId,
          version: chapter.version,
          confirmed: true,
        }),
      });
      await refresh();
      setConfirm(false);
      setPreview(false);
      setNotice("Capítulo publicado.");
    });
  }
  async function withdraw() {
    if (!chapter) return;
    await action(async () => {
      await request(`/chapters/${chapter.id}/withdraw`, { method: "POST" });
      await refresh();
      setNotice("Publicación retirada.");
    });
  }
  const workCoverSrc = work?.coverUrl
    ? appendCacheBust(work.coverUrl, coverBust[work.id])
    : null;
  const pages = draftPages ?? chapter?.pages ?? [];
  const editable =
    chapter?.revisionStatus === "READY" &&
    work?.status !== "WITHDRAWN" &&
    progress === null;
  const canPublish =
    !draftPages &&
    editable &&
    !!chapter?.pages.length &&
    chapter.revisionStatus === "READY";
  return (
    <section className="publisher">
      <header className="pub-head">
        <div>
          <span className="pub-kicker">KORNHWA · ESTUDIO EDITORIAL</span>
          <h1>Publicaciones</h1>
          <p>Prepara, revisa y publica capítulos.</p>
        </div>
            <button
              type="button"
              className="pub-primary"
              onClick={() => {
                setError("");
                setForm("work");
              }}
            >
              <Plus size={18} /> Nueva obra
            </button>
      </header>
      {error && (
        <div className="pub-alert" role="alert">
          {error}
          <button aria-label="Cerrar aviso" onClick={() => setError("")}>
            <X size={17} />
          </button>
        </div>
      )}
      {notice && (
        <p className="pub-notice" role="status">
          {notice}
        </p>
      )}
      {loading ? (
        <p className="pub-empty">Cargando obras…</p>
      ) : (
        <div className="pub-layout">
          <aside className="pub-sidebar">
            <label htmlFor="pub-work">Obra</label>
            <select
              id="pub-work"
              value={workId}
              onChange={(e) => {
                setWorkId(e.target.value);
                setChapterId("");
                setDraftPages(null);
              }}
            >
              <option value="">Selecciona una obra</option>
              {works.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.title}
                </option>
              ))}
            </select>
            {work && (
              <div className="pub-sidebar-work">
                <div className="pub-sidebar-thumb">
                  {workCoverSrc ? (
                    <img src={workCoverSrc} alt={`Portada de ${work.title}`} />
                  ) : (
                    <ImageIcon size={18} aria-hidden="true" />
                  )}
                </div>
                <div className="pub-sidebar-meta">
                  <strong>{work.title}</strong>
                  <span>
                    {workTypeLabel[work.type] ?? work.type}
                    {work.demography ? ` · ${work.demography}` : ""}
                  </span>
                  {chapter && (
                    <button
                      type="button"
                      className="pub-sidebar-link"
                      onClick={() => {
                        setChapterId("");
                        setPreview(false);
                        setDraftPages(null);
                        setUndoPages(null);
                      }}
                    >
                      Portada y ficha
                    </button>
                  )}
                </div>
              </div>
            )}
            <div className="pub-chapter-head">
              <h2>Capítulos</h2>
              <button
                aria-label="Crear capítulo"
                onClick={() => setForm("chapter")}
                disabled={!work || work.status === "WITHDRAWN"}
              >
                <Plus size={18} />
              </button>
            </div>
            {work?.chapters.map((c) => (
              <button
                className={`pub-chapter ${chapterId === c.id ? "selected" : ""}`}
                key={c.id}
                onClick={() => {
                  setChapterId(c.id);
                  setPreview(false);
                  setDraftPages(null);
                  setUndoPages(null);
                }}
              >
                <span>
                  Cap. {c.number}
                  {c.title ? ` · ${c.title}` : ""}
                </span>
                <small>
                  {stateLabel[c.revisionStatus] ?? c.revisionStatus}
                </small>
              </button>
            ))}
            {work && work.chapters.length === 0 && (
              <p className="pub-muted">
                Aún no hay capítulos. Usa + para añadir el primero.
              </p>
            )}
          </aside>
          <section className="pub-editor">
            {!work ? (
              <div className="pub-empty">
                <ImageIcon />
                <h2>Elige una obra para comenzar</h2>
                <p>Crea una obra y añade su primer capítulo.</p>
              </div>
            ) : !chapter ? (
              <div className="pub-work-overview">
                <div className="pub-work-hero">
                  <div
                    className={`pub-cover-drop pub-cover-panel${
                      workCoverDrag ? " is-drag-over" : ""
                    }${work.status === "WITHDRAWN" ? " is-disabled" : ""}`}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (work.status !== "WITHDRAWN" && !uploadingCover) {
                        setWorkCoverDrag(true);
                      }
                    }}
                    onDragLeave={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                        setWorkCoverDrag(false);
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      setWorkCoverDrag(false);
                      if (work.status === "WITHDRAWN" || uploadingCover) return;
                      const droppedFile = e.dataTransfer.files?.[0] ?? null;
                      if (droppedFile) void handleUpdateWorkCover(droppedFile);
                    }}
                  >
                    <div className="pub-cover-thumb">
                      {workCoverSrc ? (
                        <img
                          src={workCoverSrc}
                          alt={`Portada de ${work.title}`}
                        />
                      ) : (
                        <div className="pub-cover-placeholder">
                          <ImageIcon size={28} aria-hidden="true" />
                          <span>Sin portada</span>
                        </div>
                      )}
                    </div>
                    <div className="pub-cover-drop-copy">
                      <strong>Portada de la obra</strong>
                      <p>
                        {workCoverDrag
                          ? "Suelta la imagen para actualizar la portada."
                          : "Arrastra una imagen aquí o selecciona un archivo (JPG, PNG, WebP)."}
                      </p>
                      <button
                        type="button"
                        className="pub-secondary"
                        disabled={
                          work.status === "WITHDRAWN" || uploadingCover
                        }
                        onClick={() => workCoverInput.current?.click()}
                      >
                        {uploadingCover ? (
                          <>
                            <LoaderCircle size={16} className="pub-spin" />
                            Subiendo portada…
                          </>
                        ) : (
                          <>
                            <ImagePlus size={16} />
                            {workCoverSrc
                              ? "Actualizar portada"
                              : "Subir portada"}
                          </>
                        )}
                      </button>
                      <input
                        ref={workCoverInput}
                        hidden
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        aria-label="Seleccionar nueva portada"
                        onChange={(e) => {
                          const file = e.target.files?.[0] ?? null;
                          e.target.value = "";
                          if (file) void handleUpdateWorkCover(file);
                        }}
                      />
                    </div>
                  </div>

                  <div className="pub-work-meta">
                    <div className="pub-work-badges">
                      <span className="pub-status">
                        {workTypeLabel[work.type] ?? work.type}
                      </span>
                      {work.demography && (
                        <span className="pub-status pub-status-accent">
                          {work.demography}
                        </span>
                      )}
                      {work.category && (
                        <span className="pub-status">{work.category}</span>
                      )}
                      {work.contentRating && (
                        <span className="pub-status">{work.contentRating}</span>
                      )}
                      <span className="pub-status">
                        {stateLabel[work.status] ?? work.status}
                      </span>
                    </div>
                    <h2>{work.title}</h2>
                    {work.aliases && work.aliases.length > 0 && (
                      <p className="pub-work-aliases">
                        Nombres asociados: {work.aliases.join(" · ")}
                      </p>
                    )}
                    <dl className="pub-work-dl">
                      {work.author && (
                        <div>
                          <dt>Autoría</dt>
                          <dd>{work.author}</dd>
                        </div>
                      )}
                      {work.artist && (
                        <div>
                          <dt>Ilustrador</dt>
                          <dd>{work.artist}</dd>
                        </div>
                      )}
                      {work.releaseYear && (
                        <div>
                          <dt>Año</dt>
                          <dd>{work.releaseYear}</dd>
                        </div>
                      )}
                    </dl>
                    {work.genres.length > 0 && (
                      <div className="pub-work-genres">
                        {work.genres.map((genre) => (
                          <span className="pub-genre-chip" key={genre}>
                            {genre}
                          </span>
                        ))}
                      </div>
                    )}
                    {work.synopsis && (
                      <p className="pub-work-synopsis">{work.synopsis}</p>
                    )}
                    <div className="pub-work-actions">
                      <button
                        type="button"
                        className="pub-primary"
                        disabled={work.status === "WITHDRAWN"}
                        onClick={() => {
                          setError("");
                          setForm("chapter");
                        }}
                      >
                        <Plus size={17} /> Crear capítulo
                      </button>
                      {!["DRAFT", "WITHDRAWN"].includes(work.status) && (
                        <button
                          type="button"
                          className="pub-secondary danger"
                          onClick={() => setWithdrawConfirm(true)}
                        >
                          Retirar obra
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <>
                <div className="pub-title">
                  <div>
                    <span className="pub-kicker">
                      {work.title} · CAPÍTULO {chapter.number}
                    </span>
                    <h2>{chapter.title || "Capítulo " + chapter.number}</h2>
                    <span className="pub-status">
                      {stateLabel[chapter.revisionStatus]}
                      {chapter.currentRevisionId &&
                      chapter.currentRevisionId !== chapter.revisionId
                        ? " · Corrección"
                        : ""}
                    </span>
                  </div>
                  <div className="pub-actions">
                    {!!pages.length && (
                      <button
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
                          className="pub-secondary"
                          onClick={() => void correct()}
                        >
                          Crear corrección
                        </button>
                      )}
                    {chapter.status === "PUBLISHED" && (
                      <button
                        className="pub-secondary danger"
                        onClick={() => setWithdrawConfirm(true)}
                      >
                        Retirar
                      </button>
                    )}
                    {editable && (
                      <button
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
                      className={`pub-upload${
                        chapterUploadDrag ? " is-drag-over" : ""
                      }`}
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
                              ? "Suelta aquí el PDF o las imágenes para subirlas."
                              : "Arrastra un PDF o imágenes JPG, PNG o WebP, o elígelos desde tu equipo. Máximo 150 MB, 15 MB por imagen y 200 páginas."}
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
                        accept="application/pdf,image/jpeg,image/png,image/webp"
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
                          <button onClick={() => void retry()}>
                            <RotateCcw size={15} />
                            Reintentar
                          </button>
                        )}
                      </>
                    ) : (
                      <>
                        <LoaderCircle size={17} />
                        {stateLabel[chapter.job.status]}
                      </>
                    )}
                  </div>
                )}
                {!!pages.length && (
                  <div className="pub-pages-head">
                    <div>
                      <h3>{preview ? "Vista previa" : "Orden de lectura"}</h3>
                      <span>
                        {pages.length} páginas
                        {editable ? " · Arrastra o usa las flechas" : ""}
                      </span>
                    </div>
                    {undoPages && (
                      <button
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
                        {p.warning && (
                          <p className="page-warning">{p.warning}</p>
                        )}
                        {editable && (
                          <>
                            <div>
                              <button
                                disabled={!i}
                                aria-label={
                                  "Mover página " + (i + 1) + " arriba"
                                }
                                onClick={() => move(i, i - 1)}
                              >
                                <ArrowUp size={16} />
                              </button>
                              <button
                                disabled={i === pages.length - 1}
                                aria-label={
                                  "Mover página " + (i + 1) + " abajo"
                                }
                                onClick={() => move(i, i + 1)}
                              >
                                <ArrowDown size={16} />
                              </button>
                              <button
                                disabled={pages.length === 1}
                                aria-label={"Eliminar página " + (i + 1)}
                                onClick={() => {
                                  setUndoPages(pages);
                                  setDraftPages(
                                    pages.filter((page) => page.id !== p.id),
                                  );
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
                                onChange={(e) =>
                                  move(i, Number(e.target.value) - 1)
                                }
                              >
                                {pages.map((_, j) => (
                                  <option key={j}>{j + 1}</option>
                                ))}
                              </select>
                            </label>
                            <button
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
                      ? `${chapter.pages.length} páginas listas para revisar`
                      : "Importa páginas para habilitar la publicación"}
                  </span>
                  {chapter.status === "PUBLISHED" && (
                    <a
                      className="pub-secondary"
                      href={`#publicado/${chapter.id}`}
                    >
                      Abrir publicación
                    </a>
                  )}
                </div>
              </>
            )}
          </section>
        </div>
      )}
      {form && (
        <div className="pub-modal-backdrop">
          <form
            className={`pub-modal pub-form${
              form === "work" ? " pub-modal-work" : ""
            }`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="pub-modal-title"
            onSubmit={(e) =>
              void (form === "work" ? createWork(e) : createChapter(e))
            }
          >
            <div className="pub-modal-head">
              <h2 id="pub-modal-title">
                {form === "work" ? "Crear obra" : "Crear capítulo"}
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
            {form === "work" ? (
              <div className="pub-form-scroll">
                <div
                  className={`pub-cover-drop${
                    createCoverDrag ? " is-drag-over" : ""
                  }`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setCreateCoverDrag(true);
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                      setCreateCoverDrag(false);
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    setCreateCoverDrag(false);
                    const file = e.dataTransfer.files?.[0] ?? null;
                    if (file) selectCreateCover(file);
                  }}
                >
                  <div className="pub-cover-thumb pub-cover-thumb-sm">
                    {createCoverPreview ? (
                      <img
                        src={createCoverPreview}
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
                    <strong>Portada / Carátula (opcional)</strong>
                    <p>
                      {createCoverDrag
                        ? "Suelta la imagen aquí."
                        : "Arrastra una imagen JPG, PNG o WebP o elígela desde tu equipo."}
                    </p>
                    <div className="pub-cover-drop-actions">
                      <button
                        type="button"
                        className="pub-secondary"
                        onClick={() => createCoverInput.current?.click()}
                      >
                        <Upload size={15} />
                        {createCoverPreview
                          ? "Cambiar portada"
                          : "Elegir portada"}
                      </button>
                      {createCoverPreview && (
                        <button
                          type="button"
                          className="pub-secondary danger"
                          onClick={() => selectCreateCover(null)}
                        >
                          <Trash2 size={15} />
                          Quitar
                        </button>
                      )}
                    </div>
                    <input
                      ref={createCoverInput}
                      hidden
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      aria-label="Seleccionar portada de la obra"
                      onChange={(e) => {
                        const file = e.target.files?.[0] ?? null;
                        e.target.value = "";
                        if (file) selectCreateCover(file);
                      }}
                    />
                  </div>
                </div>

                <label>
                  Título
                  <input name="title" required maxLength={200} />
                </label>

                <label>
                  Nombres asociados / alternativos (separados por coma)
                  <input
                    name="aliases"
                    placeholder="Ej. Título original, Romaji, Inglés"
                  />
                </label>

                <div className="pub-form-row">
                  <label>
                    Autoría
                    <input name="author" required maxLength={200} />
                  </label>
                  <label>
                    Ilustrador / Artista
                    <input name="artist" maxLength={200} />
                  </label>
                </div>

                <div className="pub-form-row">
                  <label>
                    Formato
                    <select name="type" defaultValue="MANHWA">
                      <option value="MANHWA">Manhwa</option>
                      <option value="MANGA">Manga</option>
                      <option value="MANHUA">Manhua</option>
                      <option value="COMIC">Cómic</option>
                    </select>
                  </label>
                  <label>
                    Demografía
                    <select name="demography" defaultValue="">
                      <option value="">Sin especificar</option>
                      {DEMOGRAPHY_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="pub-form-row">
                  <label>
                    Categoría
                    <select name="category" defaultValue="">
                      <option value="">Sin especificar</option>
                      {CATEGORY_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Clasificación
                    <select name="contentRating" defaultValue="">
                      <option value="">Sin especificar</option>
                      {CONTENT_RATING_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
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
                    />
                  </label>
                  <label>
                    Géneros (separados por coma)
                    <input name="genres" placeholder="Acción, Fantasía, Drama" />
                  </label>
                </div>

                <label>
                  Sinopsis
                  <textarea name="synopsis" rows={4} maxLength={10000} />
                </label>

                <label className="pub-checkbox">
                  <input name="downloadsEnabled" type="checkbox" />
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
            <div className="pub-modal-actions">
              <button
                type="button"
                className="pub-secondary"
                disabled={savingForm}
                onClick={closeFormModal}
              >
                Cancelar
              </button>
              <button className="pub-primary" disabled={savingForm}>
                {savingForm ? (
                  <>
                    <LoaderCircle size={16} className="pub-spin" />
                    Guardando…
                  </>
                ) : (
                  "Guardar"
                )}
              </button>
            </div>
          </form>
        </div>
      )}
      {confirm && (
        <div className="pub-modal-backdrop">
          <section className="pub-modal" role="dialog" aria-modal="true">
            <h2>Confirmar publicación</h2>
            <p>
              Confirmo que tengo autorización para publicar {work?.title},
              capítulo {chapter?.number}, con {chapter?.pages.length} páginas.
            </p>
            <div>
              <button
                className="pub-secondary"
                onClick={() => setConfirm(false)}
              >
                Revisar
              </button>
              <button className="pub-primary" onClick={() => void publish()}>
                Confirmar y publicar
              </button>
            </div>
          </section>
        </div>
      )}
      {withdrawConfirm && (
        <div className="pub-modal-backdrop">
          <section className="pub-modal" role="dialog" aria-modal="true">
            <h2>Confirmar retirada</h2>
            <p>
              La publicación dejará de estar disponible para nuevas lecturas.
            </p>
            <div>
              <button
                className="pub-secondary"
                onClick={() => setWithdrawConfirm(false)}
              >
                Cancelar
              </button>
              <button
                className="pub-primary"
                onClick={() =>
                  void action(async () => {
                    if (chapter?.status === "PUBLISHED") await withdraw();
                    else if (work) {
                      await request(`/works/${work.id}/withdraw`, {
                        method: "POST",
                      });
                      await refresh();
                      setNotice("Obra retirada.");
                    }
                    setWithdrawConfirm(false);
                  })
                }
              >
                Retirar
              </button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
