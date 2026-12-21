"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  Eye,
  FileUp,
  Image as ImageIcon,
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
  author: string;
  type: string;
  status: string;
  downloadsEnabled: boolean;
  genres: string[];
  chapters: Chapter[];
};
const stateLabel: Record<string, string> = {
  DRAFT: "Borrador",
  PROCESSING: "Procesando",
  READY: "Listo para revisar",
  PUBLISHED: "Publicado",
  WITHDRAWN: "Retirado",
  FAILED: "Fallido",
  QUEUED: "En espera",
  RUNNING: "Procesando",
  SUCCEEDED: "Completado",
};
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

export default function Publisher() {
  const [works, setWorks] = useState<Work[]>([]),
    [workId, setWorkId] = useState(""),
    [chapterId, setChapterId] = useState(""),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [progress, setProgress] = useState<number | null>(null),
    [preview, setPreview] = useState(false),
    [destination, setDestination] = useState(""),
    [undoPages, setUndoPages] = useState<Page[] | null>(null),
    [confirm, setConfirm] = useState(false),
    [withdrawConfirm, setWithdrawConfirm] = useState(false),
    [form, setForm] = useState<"work" | "chapter" | null>(null),
    [draftPages, setDraftPages] = useState<Page[] | null>(null);
  const drag = useRef(-1),
    input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    setPreview(false);
    setDraftPages(null);
    setUndoPages(null);
    setError("");
  }, [workId, chapterId]);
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
  async function createWork(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    await action(async () => {
      const result = await request<{ id: string }>("/works", {
        method: "POST",
        body: JSON.stringify({
          title: String(data.get("title")).trim(),
          synopsis: String(data.get("synopsis")).trim(),
          author: String(data.get("author")).trim(),
          type: String(data.get("type")),
          genres: String(data.get("genres"))
            .split(",")
            .map((v) => v.trim())
            .filter(Boolean),
          downloadsEnabled: data.has("downloadsEnabled"),
        }),
      });
      await refresh();
      setWorkId(result.id);
      setChapterId("");
      setForm(null);
      setNotice("Obra creada.");
    });
  }
  async function createChapter(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!work) return;
    const data = new FormData(event.currentTarget);
    await action(async () => {
      const c = await request<{ id: string }>(`/works/${work.id}/chapters`, {
        method: "POST",
        body: JSON.stringify({
          number: String(data.get("number")).trim(),
          title: String(data.get("title")).trim(),
        }),
      });
      await refresh();
      setChapterId(c.id);
      setForm(null);
      setNotice("Borrador creado.");
    });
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
        <button className="pub-primary" onClick={() => setForm("work")}>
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
              <div className="pub-empty">
                <h2>{work.title}</h2>
                <p>Selecciona un capítulo o crea un borrador.</p>
                <button
                  className="pub-primary"
                  disabled={work.status === "WITHDRAWN"}
                  onClick={() => setForm("chapter")}
                >
                  <Plus size={17} /> Crear capítulo
                </button>
                {!["DRAFT", "WITHDRAWN"].includes(work.status) && (
                  <button
                    className="pub-secondary danger"
                    onClick={() => setWithdrawConfirm(true)}
                  >
                    Retirar obra
                  </button>
                )}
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
                    <div className="pub-upload">
                      <div>
                        <FileUp />
                        <div>
                          <strong>Importar páginas</strong>
                          <p>
                            Un PDF o un lote de JPG, PNG o WebP. Máximo 150 MB,
                            15 MB por imagen y 200 páginas.
                          </p>
                        </div>
                      </div>
                      <button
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
                        draggable={editable}
                        onDragStart={() => (drag.current = i)}
                        onDragEnd={() => (drag.current = -1)}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={() => {
                          if (editable) move(drag.current, i);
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
            className="pub-modal pub-form"
            onSubmit={(e) =>
              void (form === "work" ? createWork(e) : createChapter(e))
            }
          >
            {error && <p role="alert">{error}</p>}
            <h2>{form === "work" ? "Crear obra" : "Crear capítulo"}</h2>
            {form === "work" ? (
              <>
                <label>
                  Título
                  <input name="title" required />
                </label>
                <label>
                  Autoría
                  <input name="author" required />
                </label>
                <label>
                  Formato
                  <select name="type">
                    <option value="MANHWA">Manhwa</option>
                    <option value="MANGA">Manga</option>
                    <option value="MANHUA">Manhua</option>
                    <option value="COMIC">Cómic</option>
                  </select>
                </label>
                <label>
                  Géneros (separados por coma)
                  <input name="genres" />
                </label>
                <label>
                  Sinopsis
                  <textarea name="synopsis" rows={4} />
                </label>
                <label>
                  <input name="downloadsEnabled" type="checkbox" /> Permitir
                  descargas
                </label>
              </>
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
            <div>
              <button
                type="button"
                className="pub-secondary"
                onClick={() => setForm(null)}
              >
                Cancelar
              </button>
              <button className="pub-primary">Guardar</button>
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
