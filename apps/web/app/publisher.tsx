"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BookOpen,
  CheckCircle2,
  Eye,
  FileClock,
  FileUp,
  Image as ImageIcon,
  ImagePlus,
  LayoutGrid,
  LoaderCircle,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Send,
  Table2,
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

type LiveStatusTone =
  | "queued"
  | "processing"
  | "ready"
  | "published"
  | "failed"
  | "withdrawn"
  | "draft";

type WithdrawTarget =
  | { kind: "work"; work: Work }
  | { kind: "chapter"; chapter: Chapter }
  | null;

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

const WORK_STATUS_FILTER_OPTIONS = [
  "DRAFT",
  "ONGOING",
  "COMPLETED",
  "HIATUS",
  "CANCELLED",
  "WITHDRAWN",
] as const;

const EDITABLE_WORK_STATUS_OPTIONS = [
  "DRAFT",
  "ONGOING",
  "COMPLETED",
  "HIATUS",
  "CANCELLED",
] as const;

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
const headers = { "X-Kornhwa": "studio" };
const terminal = ["SUCCEEDED", "FAILED"];

function isSupportedCoverFile(file: File): boolean {
  if (file.type) return COVER_MIME_TYPES.has(file.type);
  return /\.(jpe?g|png|webp)$/i.test(file.name);
}

function appendCacheBust(url: string, version?: number): string {
  if (!version) return url;
  return `${url}${url.includes("?") ? "&" : "?"}v=${version}`;
}

function normalizeSearch(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function workStatusTone(status: string): string {
  switch (status) {
    case "ONGOING":
      return "is-ongoing";
    case "COMPLETED":
      return "is-completed";
    case "HIATUS":
      return "is-hiatus";
    case "CANCELLED":
    case "WITHDRAWN":
      return "is-withdrawn";
    default:
      return "is-draft";
  }
}

function getChapterLiveStatus(chapter: Chapter): {
  label: string;
  tone: LiveStatusTone;
  hasPendingCorrection: boolean;
} {
  const hasPendingCorrection = Boolean(
    chapter.currentRevisionId &&
      chapter.revisionId &&
      chapter.currentRevisionId !== chapter.revisionId,
  );
  if (chapter.job?.status === "QUEUED") {
    return { label: "En cola", tone: "queued", hasPendingCorrection };
  }
  if (
    chapter.job?.status === "RUNNING" ||
    chapter.revisionStatus === "PROCESSING" ||
    chapter.status === "PROCESSING"
  ) {
    return { label: "Procesando", tone: "processing", hasPendingCorrection };
  }
  if (
    chapter.job?.status === "FAILED" ||
    chapter.revisionStatus === "FAILED" ||
    chapter.status === "FAILED"
  ) {
    return { label: "Error", tone: "failed", hasPendingCorrection };
  }
  if (chapter.status === "WITHDRAWN") {
    return { label: "Retirado", tone: "withdrawn", hasPendingCorrection };
  }
  if (chapter.status === "PUBLISHED") {
    return { label: "Publicado", tone: "published", hasPendingCorrection };
  }
  if (chapter.revisionStatus === "READY" || chapter.status === "READY") {
    return { label: "Listo", tone: "ready", hasPendingCorrection };
  }
  return { label: "Borrador", tone: "draft", hasPendingCorrection };
}

function getWorkJobSummary(work: Work) {
  let queued = 0;
  let running = 0;
  let failed = 0;
  for (const c of work.chapters) {
    if (c.job?.status === "QUEUED") queued += 1;
    else if (
      c.job?.status === "RUNNING" ||
      (!c.job && c.revisionStatus === "PROCESSING")
    ) {
      running += 1;
    } else if (
      c.job?.status === "FAILED" ||
      (!c.job && c.revisionStatus === "FAILED")
    ) {
      failed += 1;
    }
  }
  return {
    queued,
    running,
    active: queued + running,
    failed,
  };
}

function formatPagesCount(count: number): string {
  if (count === 0) return "Sin páginas";
  return count === 1 ? "1 página" : `${count} páginas`;
}

function formatPublishedChaptersSummary(work: Work): string {
  const total = work.chapters.length;
  const published = work.chapters.filter((c) => c.status === "PUBLISHED").length;
  const pubLabel = published === 1 ? "1 publicado" : `${published} publicados`;
  return `${pubLabel} · ${total} total`;
}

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
  const [works, setWorks] = useState<Work[]>([]);
  const [workId, setWorkId] = useState(initialWorkId || "");
  const [chapterId, setChapterId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [preview, setPreview] = useState(false);
  const [undoPages, setUndoPages] = useState<Page[] | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [withdrawTarget, setWithdrawTarget] = useState<WithdrawTarget>(null);
  const [form, setForm] = useState<
    "create-work" | "edit-work" | "chapter" | null
  >(null);
  const [editingWork, setEditingWork] = useState<Work | null>(null);
  const [savingForm, setSavingForm] = useState(false);
  const [draftPages, setDraftPages] = useState<Page[] | null>(null);
  const [modalCoverFile, setModalCoverFile] = useState<File | null>(null);
  const [modalCoverPreview, setModalCoverPreview] = useState<string | null>(
    null,
  );
  const [modalCoverDrag, setModalCoverDrag] = useState(false);
  const [workCoverDrag, setWorkCoverDrag] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [coverBust, setCoverBust] = useState<Record<string, number>>({});
  const [chapterUploadDrag, setChapterUploadDrag] = useState(false);
  const [draggingPageIndex, setDraggingPageIndex] = useState<number | null>(
    null,
  );
  const [dragOverPageIndex, setDragOverPageIndex] = useState<number | null>(
    null,
  );

  // Dashboard filter & view state
  const [searchQuery, setSearchQuery] = useState("");
  const [filterFormat, setFilterFormat] = useState("");
  const [filterDemography, setFilterDemography] = useState("");
  const [filterStatus, setFilterStatus] = useState("");
  const [viewMode, setViewMode] = useState<"grid" | "table">("grid");

  const appliedInitialRef = useRef(false);
  useEffect(() => {
    if (appliedInitialRef.current || !initialWorkId || !works.length) return;
    if (works.some((w) => w.id === initialWorkId)) {
      setWorkId(initialWorkId);
      if (initialAction === "nuevo-capitulo") setForm("chapter");
      appliedInitialRef.current = true;
    }
  }, [initialWorkId, initialAction, works]);

  const drag = useRef(-1);
  const input = useRef<HTMLInputElement>(null);
  const modalCoverInput = useRef<HTMLInputElement>(null);
  const workCoverInput = useRef<HTMLInputElement>(null);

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
      if (modalCoverPreview) URL.revokeObjectURL(modalCoverPreview);
    };
  }, [modalCoverPreview]);

  useEffect(() => {
    if (!form && !confirm && !withdrawTarget) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (form && !savingForm) {
        setForm(null);
        setEditingWork(null);
        setModalCoverFile(null);
        setModalCoverPreview(null);
        setModalCoverDrag(false);
        setError("");
      } else if (confirm) {
        setConfirm(false);
      } else if (withdrawTarget) {
        setWithdrawTarget(null);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [form, savingForm, confirm, withdrawTarget]);

  const work = works.find((item) => item.id === workId) ?? null;
  const chapter = work?.chapters.find((item) => item.id === chapterId) ?? null;

  const refresh = useCallback(async () => {
    const data = await request<Work[]>("/works");
    setWorks(data);
    return data;
  }, []);

  useEffect(() => {
    void refresh()
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, [refresh]);

  // Live poll for active chapter job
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

  // Live poll across catalog when any background job is queued or running (outside single-chapter view)
  const hasAnyActiveBackgroundJob = useMemo(
    () =>
      works.some((w) =>
        w.chapters.some(
          (c) =>
            c.id !== chapterId &&
            ((c.job && !terminal.includes(c.job.status)) ||
              c.revisionStatus === "PROCESSING"),
        ),
      ),
    [works, chapterId],
  );

  useEffect(() => {
    if (!hasAnyActiveBackgroundJob) return;
    const timer = window.setInterval(() => {
      void refresh().catch(() => {});
    }, 3000);
    return () => window.clearInterval(timer);
  }, [hasAnyActiveBackgroundJob, refresh]);

  // KPI metrics calculated directly from works
  const kpis = useMemo(() => {
    let publishedWorks = 0;
    let publishedChapters = 0;
    let draftReviewChapters = 0;
    let jobsInQueueOrError = 0;

    for (const w of works) {
      if (w.status !== "DRAFT" && w.status !== "WITHDRAWN") {
        publishedWorks += 1;
      }
      for (const c of w.chapters) {
        if (c.status === "PUBLISHED") {
          publishedChapters += 1;
        }
        if (
          ["DRAFT", "READY", "PROCESSING"].includes(c.status) ||
          ["DRAFT", "READY", "PROCESSING"].includes(c.revisionStatus)
        ) {
          draftReviewChapters += 1;
        }
        if (c.job && ["QUEUED", "RUNNING", "FAILED"].includes(c.job.status)) {
          jobsInQueueOrError += 1;
        }
      }
    }
    return {
      publishedWorks,
      publishedChapters,
      draftReviewChapters,
      jobsInQueueOrError,
    };
  }, [works]);

  const demographyFilterOptions = useMemo(() => {
    const set = new Set<string>(DEMOGRAPHY_OPTIONS);
    for (const w of works) {
      if (w.demography) set.add(w.demography);
    }
    return Array.from(set);
  }, [works]);

  const filteredWorks = useMemo(() => {
    const q = normalizeSearch(searchQuery);
    return works.filter((w) => {
      if (filterFormat && w.type !== filterFormat) return false;
      if (filterDemography && (w.demography ?? "") !== filterDemography)
        return false;
      if (filterStatus && w.status !== filterStatus) return false;
      if (q) {
        const matchesTitle = normalizeSearch(w.title).includes(q);
        const matchesAuthor = normalizeSearch(w.author ?? "").includes(q);
        const matchesAlias = (w.aliases ?? []).some((alias) =>
          normalizeSearch(alias).includes(q),
        );
        if (!matchesTitle && !matchesAuthor && !matchesAlias) return false;
      }
      return true;
    });
  }, [works, searchQuery, filterFormat, filterDemography, filterStatus]);

  const hasActiveFilters = Boolean(
    searchQuery.trim() || filterFormat || filterDemography || filterStatus,
  );

  function clearFilters() {
    setSearchQuery("");
    setFilterFormat("");
    setFilterDemography("");
    setFilterStatus("");
  }

  function openWorkWorkspace(targetWorkId: string) {
    setWorkId(targetWorkId);
    setChapterId("");
    setError("");
    setNotice("");
  }

  function openCreateWorkModal() {
    setError("");
    setEditingWork(null);
    setModalCoverFile(null);
    setModalCoverPreview(null);
    setModalCoverDrag(false);
    setForm("create-work");
  }

  function openEditWorkModal(targetWork: Work) {
    setError("");
    setEditingWork(targetWork);
    setModalCoverFile(null);
    setModalCoverPreview(null);
    setModalCoverDrag(false);
    setForm("edit-work");
  }

  function openCreateChapterModal(targetWork?: Work) {
    if (targetWork && targetWork.id !== workId) {
      setWorkId(targetWork.id);
      setChapterId("");
    }
    setError("");
    setForm("chapter");
  }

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
    setEditingWork(null);
    setModalCoverFile(null);
    setModalCoverPreview(null);
    setModalCoverDrag(false);
    setError("");
  }

  function selectModalCover(file: File | null) {
    if (!file) {
      setModalCoverFile(null);
      setModalCoverPreview(null);
      return;
    }
    if (!isSupportedCoverFile(file)) {
      setError("La portada debe ser una imagen JPG, PNG o WebP.");
      return;
    }
    setError("");
    setModalCoverFile(file);
    setModalCoverPreview(URL.createObjectURL(file));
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

  async function submitWorkForm(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingForm) return;
    const isEdit = form === "edit-work" && editingWork !== null;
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
    const basePayload = {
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
    };
    const pendingCover = modalCoverFile;
    setSavingForm(true);
    try {
      await action(async () => {
        if (isEdit && editingWork) {
          const nextStatus = String(
            data.get("status") ?? editingWork.status,
          ).trim();
          await request(`/works/${encodeURIComponent(editingWork.id)}`, {
            method: "PATCH",
            body: JSON.stringify({
              ...basePayload,
              status: nextStatus || editingWork.status,
            }),
          });
          let coverError = "";
          if (pendingCover) {
            try {
              await uploadWorkCover(editingWork.id, pendingCover);
            } catch (err) {
              coverError = (err as Error).message;
            }
          }
          await refresh();
          setForm(null);
          setEditingWork(null);
          setModalCoverFile(null);
          setModalCoverPreview(null);
          setModalCoverDrag(false);
          if (coverError) {
            setError(
              `Obra actualizada, pero no se pudo subir la portada: ${coverError}`,
            );
          } else {
            setNotice(
              pendingCover
                ? "Obra y portada actualizadas."
                : "Obra actualizada.",
            );
          }
          return;
        }

        const result = await request<{ id: string }>("/works", {
          method: "POST",
          body: JSON.stringify(basePayload),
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
        setEditingWork(null);
        setModalCoverFile(null);
        setModalCoverPreview(null);
        setModalCoverDrag(false);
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
        setNotice("Capítulo creado. Ya puedes importar las páginas.");
      });
    } finally {
      setSavingForm(false);
    }
  }

  useEffect(() => {
    function handlePaste(event: ClipboardEvent) {
      const items = event.clipboardData?.items;
      if (!items) return;
      const images: File[] = [];
      for (const item of Array.from(items)) {
        if (item.kind === "file" && item.type.startsWith("image/")) {
          const blob = item.getAsFile();
          if (blob) {
            const ext =
              blob.type === "image/jpeg"
                ? "jpg"
                : blob.type === "image/webp"
                  ? "webp"
                  : "png";
            const named =
              blob.name && blob.name !== "image.png"
                ? blob
                : new File([blob], `pegado-${Date.now()}-${images.length + 1}.${ext}`, {
                    type: blob.type,
                  });
            images.push(named);
          }
        }
      }
      if (!images.length) return;
      if (form === "create-work" || form === "edit-work") {
        event.preventDefault();
        selectModalCover(images[0]);
        setNotice("Portada pegada desde el portapapeles.");
      } else if (chapter && !form && !confirm) {
        event.preventDefault();
        upload(images);
        setNotice(
          images.length === 1
            ? "Imagen pegada desde el portapapeles."
            : `${images.length} imágenes pegadas desde el portapapeles.`,
        );
      } else if (work && work.status !== "WITHDRAWN" && !form && !confirm) {
        event.preventDefault();
        void handleUpdateWorkCover(images[0]);
      }
    }
    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  });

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

  function upload(files: FileList | File[] | null, replaceId?: string) {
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

  async function retry(targetChapter?: Chapter) {
    const target = targetChapter ?? chapter;
    if (!target) return;
    await action(async () => {
      await request(`/chapters/${target.id}/retry`, { method: "POST" });
      const fresh = await request<Chapter>(`/chapters/${target.id}`);
      updateChapter(fresh);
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

  async function confirmWithdraw() {
    if (!withdrawTarget) return;
    await action(async () => {
      if (withdrawTarget.kind === "chapter") {
        await request(`/chapters/${withdrawTarget.chapter.id}/withdraw`, {
          method: "POST",
        });
        await refresh();
        setNotice("Capítulo retirado de lectura pública.");
      } else {
        await request(`/works/${withdrawTarget.work.id}/withdraw`, {
          method: "POST",
        });
        await refresh();
        setNotice("Obra retirada de lectura pública.");
      }
      setWithdrawTarget(null);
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

  const existingEditCoverUrl =
    form === "edit-work" && editingWork?.coverUrl
      ? appendCacheBust(editingWork.coverUrl, coverBust[editingWork.id])
      : null;
  const modalDisplayedCover = modalCoverPreview ?? existingEditCoverUrl;
  const chapterLiveStatus = chapter ? getChapterLiveStatus(chapter) : null;

  return (
    <section className="publisher">
      <header className="pub-head">
        <div>
          <span className="pub-kicker">KORNHWA · ESTUDIO EDITORIAL</span>
          <h1>Publicaciones</h1>
          <p>
            Gestiona tu catálogo, supervisa entregas en cola y publica
            capítulos.
          </p>
        </div>
        <div className="pub-head-actions">
          <button
            type="button"
            className="pub-primary"
            onClick={openCreateWorkModal}
          >
            <Plus size={18} /> Nueva obra
          </button>
        </div>
      </header>

      <div className="pub-kpis" aria-label="Resumen editorial">
        <article className="pub-kpi-card">
          <div className="pub-kpi-top">
            <span>Obras publicadas</span>
            <BookOpen size={17} aria-hidden="true" />
          </div>
          <strong>{kpis.publishedWorks}</strong>
          <small>
            {works.length === 1
              ? "1 obra en catálogo"
              : `${works.length} obras en catálogo`}
          </small>
        </article>

        <article className="pub-kpi-card">
          <div className="pub-kpi-top">
            <span>Capítulos publicados</span>
            <CheckCircle2 size={17} aria-hidden="true" />
          </div>
          <strong>{kpis.publishedChapters}</strong>
          <small>Disponibles para lectura</small>
        </article>

        <article className="pub-kpi-card">
          <div className="pub-kpi-top">
            <span>Borrador / revisión</span>
            <FileClock size={17} aria-hidden="true" />
          </div>
          <strong>{kpis.draftReviewChapters}</strong>
          <small>En edición o por publicar</small>
        </article>

        <article
          className={`pub-kpi-card${
            kpis.jobsInQueueOrError > 0 ? " is-attention" : ""
          }`}
        >
          <div className="pub-kpi-top">
            <span>Trabajos en cola / error</span>
            <Activity size={17} aria-hidden="true" />
          </div>
          <strong>{kpis.jobsInQueueOrError}</strong>
          <small>
            {kpis.jobsInQueueOrError > 0
              ? "Requiere seguimiento o reintento"
              : "Cola sin incidencias"}
          </small>
        </article>
      </div>

      {error && (
        <div className="pub-alert" role="alert">
          <span>{error}</span>
          <button
            type="button"
            aria-label="Cerrar aviso"
            onClick={() => setError("")}
          >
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
        <div className="pub-empty-panel">
          <LoaderCircle size={26} className="pub-spin" aria-hidden="true" />
          <p>Cargando catálogo del estudio…</p>
        </div>
      ) : !work ? (
        /* ================= VISTA PRINCIPAL DE OBRAS ================= */
        <div className="pub-dashboard">
          {works.length === 0 ? (
            <div className="pub-empty-panel">
              <div className="pub-empty-icon">
                <BookOpen size={30} aria-hidden="true" />
              </div>
              <h2>Aún no hay obras en tu estudio</h2>
              <p>
                Crea tu primera obra con su ficha completa y portada, luego
                importa capítulos desde PDF, imágenes o archivos .cbz / .zip.
              </p>
              <button
                type="button"
                className="pub-primary"
                onClick={openCreateWorkModal}
              >
                <Plus size={18} /> Nueva obra
              </button>
            </div>
          ) : (
            <>
              <div className="pub-toolbar" role="search">
                <label className="pub-search-field">
                  <Search size={16} aria-hidden="true" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Buscar por título, autoría o alias…"
                    aria-label="Buscar obras por título, autoría o alias"
                  />
                </label>

                <div className="pub-filter-group">
                  <select
                    aria-label="Filtrar por formato"
                    value={filterFormat}
                    onChange={(e) => setFilterFormat(e.target.value)}
                  >
                    <option value="">Todos los formatos</option>
                    <option value="MANHWA">Manhwa</option>
                    <option value="MANGA">Manga</option>
                    <option value="MANHUA">Manhua</option>
                    <option value="COMIC">Cómic</option>
                  </select>

                  <select
                    aria-label="Filtrar por demografía"
                    value={filterDemography}
                    onChange={(e) => setFilterDemography(e.target.value)}
                  >
                    <option value="">Todas las demografías</option>
                    {demographyFilterOptions.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Filtrar por estado"
                    value={filterStatus}
                    onChange={(e) => setFilterStatus(e.target.value)}
                  >
                    <option value="">Todos los estados</option>
                    {WORK_STATUS_FILTER_OPTIONS.map((st) => (
                      <option key={st} value={st}>
                        {stateLabel[st] ?? st}
                      </option>
                    ))}
                  </select>
                </div>

                <div
                  className="pub-view-toggle"
                  role="group"
                  aria-label="Modo de visualización"
                >
                  <button
                    type="button"
                    className={viewMode === "grid" ? "is-active" : ""}
                    aria-pressed={viewMode === "grid"}
                    onClick={() => setViewMode("grid")}
                  >
                    <LayoutGrid size={16} aria-hidden="true" />
                    <span>Cuadrícula</span>
                  </button>
                  <button
                    type="button"
                    className={viewMode === "table" ? "is-active" : ""}
                    aria-pressed={viewMode === "table"}
                    onClick={() => setViewMode("table")}
                  >
                    <Table2 size={16} aria-hidden="true" />
                    <span>Tabla</span>
                  </button>
                </div>
              </div>

              <div className="pub-results-bar">
                <span>
                  Mostrando {filteredWorks.length} de {works.length}{" "}
                  {works.length === 1 ? "obra" : "obras"}
                </span>
                {hasActiveFilters && (
                  <button
                    type="button"
                    className="pub-inline-link"
                    onClick={clearFilters}
                  >
                    Limpiar filtros
                  </button>
                )}
              </div>

              {filteredWorks.length === 0 ? (
                <div className="pub-empty-panel">
                  <Search size={26} aria-hidden="true" />
                  <h2>Sin coincidencias</h2>
                  <p>
                    Ninguna obra coincide con tu búsqueda o filtros actuales.
                  </p>
                  <button
                    type="button"
                    className="pub-secondary"
                    onClick={clearFilters}
                  >
                    Restablecer filtros
                  </button>
                </div>
              ) : viewMode === "grid" ? (
                <div className="pub-works-grid">
                  {filteredWorks.map((w) => {
                    const coverSrc = w.coverUrl
                      ? appendCacheBust(w.coverUrl, coverBust[w.id])
                      : null;
                    const jobSummary = getWorkJobSummary(w);
                    return (
                      <article className="pub-work-card" key={w.id}>
                        <div className="pub-work-card-body">
                          <div className="pub-work-card-cover">
                            {coverSrc ? (
                              <img
                                src={coverSrc}
                                alt={`Portada de ${w.title}`}
                              />
                            ) : (
                              <div className="pub-cover-placeholder">
                                <ImageIcon size={22} aria-hidden="true" />
                                <span>Sin portada</span>
                              </div>
                            )}
                          </div>

                          <div className="pub-work-card-info">
                            <div className="pub-work-badges">
                              <span className="pub-status">
                                {workTypeLabel[w.type] ?? w.type}
                              </span>
                              {w.demography && (
                                <span className="pub-status pub-status-accent">
                                  {w.demography}
                                </span>
                              )}
                              <span
                                className={`pub-status ${workStatusTone(w.status)}`}
                              >
                                {stateLabel[w.status] ?? w.status}
                              </span>
                            </div>

                            <h2>{w.title}</h2>
                            <p className="pub-work-card-author">
                              {w.author || "Autoría sin especificar"}
                              {w.artist && w.artist !== w.author
                                ? ` · Ilust. ${w.artist}`
                                : ""}
                            </p>

                            {w.aliases && w.aliases.length > 0 && (
                              <p className="pub-work-card-aliases">
                                {w.aliases.join(" · ")}
                              </p>
                            )}

                            <div className="pub-work-card-stats">
                              <span className="pub-chapters-count">
                                {formatPublishedChaptersSummary(w)}
                              </span>
                              {jobSummary.active > 0 && (
                                <span className="pub-job-pill is-active">
                                  <LoaderCircle
                                    size={13}
                                    className="pub-spin"
                                    aria-hidden="true"
                                  />
                                  {jobSummary.active} en proceso
                                </span>
                              )}
                              {jobSummary.failed > 0 && (
                                <span className="pub-job-pill is-failed">
                                  <AlertTriangle size={13} aria-hidden="true" />
                                  {jobSummary.failed} con error
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="pub-work-card-actions">
                          <button
                            type="button"
                            className="pub-primary"
                            onClick={() => openWorkWorkspace(w.id)}
                          >
                            Gestionar capítulos
                          </button>
                          <button
                            type="button"
                            className="pub-secondary"
                            onClick={() => openEditWorkModal(w)}
                          >
                            <Pencil size={15} aria-hidden="true" />
                            Editar obra
                          </button>
                          {w.status === "WITHDRAWN" ? (
                            <span className="pub-withdrawn-tag">Retirado</span>
                          ) : (
                            !["DRAFT", "WITHDRAWN"].includes(w.status) && (
                              <button
                                type="button"
                                className="pub-secondary danger"
                                onClick={() =>
                                  setWithdrawTarget({ kind: "work", work: w })
                                }
                              >
                                Retirar
                              </button>
                            )
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              ) : (
                <div className="pub-table-wrap">
                  <table className="pub-works-table">
                    <thead>
                      <tr>
                        <th scope="col">Obra</th>
                        <th scope="col">Formato / Demografía</th>
                        <th scope="col">Estado</th>
                        <th scope="col">Capítulos</th>
                        <th scope="col">Cola</th>
                        <th scope="col">Acciones</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredWorks.map((w) => {
                        const coverSrc = w.coverUrl
                          ? appendCacheBust(w.coverUrl, coverBust[w.id])
                          : null;
                        const jobSummary = getWorkJobSummary(w);
                        return (
                          <tr key={w.id}>
                            <td>
                              <div className="pub-table-work">
                                <div className="pub-table-thumb">
                                  {coverSrc ? (
                                    <img
                                      src={coverSrc}
                                      alt={`Portada de ${w.title}`}
                                    />
                                  ) : (
                                    <ImageIcon size={16} aria-hidden="true" />
                                  )}
                                </div>
                                <div className="pub-table-work-text">
                                  <strong>{w.title}</strong>
                                  <span>
                                    {w.author || "Autoría sin especificar"}
                                  </span>
                                </div>
                              </div>
                            </td>
                            <td>
                              <div className="pub-table-badges">
                                <span className="pub-status">
                                  {workTypeLabel[w.type] ?? w.type}
                                </span>
                                {w.demography && (
                                  <span className="pub-status pub-status-accent">
                                    {w.demography}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td>
                              <span
                                className={`pub-status ${workStatusTone(w.status)}`}
                              >
                                {stateLabel[w.status] ?? w.status}
                              </span>
                            </td>
                            <td>
                              <span className="pub-table-chapters">
                                {formatPublishedChaptersSummary(w)}
                              </span>
                            </td>
                            <td>
                              <div className="pub-table-jobs">
                                {jobSummary.active > 0 && (
                                  <span className="pub-job-pill is-active">
                                    <LoaderCircle
                                      size={13}
                                      className="pub-spin"
                                      aria-hidden="true"
                                    />
                                    {jobSummary.active} activo
                                    {jobSummary.active === 1 ? "" : "s"}
                                  </span>
                                )}
                                {jobSummary.failed > 0 && (
                                  <span className="pub-job-pill is-failed">
                                    <AlertTriangle
                                      size={13}
                                      aria-hidden="true"
                                    />
                                    {jobSummary.failed} error
                                    {jobSummary.failed === 1 ? "" : "es"}
                                  </span>
                                )}
                                {jobSummary.active === 0 &&
                                  jobSummary.failed === 0 && (
                                    <span className="pub-muted-sm">Al día</span>
                                  )}
                              </div>
                            </td>
                            <td>
                              <div className="pub-table-actions">
                                <button
                                  type="button"
                                  className="pub-primary pub-btn-sm"
                                  onClick={() => openWorkWorkspace(w.id)}
                                >
                                  Gestionar capítulos
                                </button>
                                <button
                                  type="button"
                                  className="pub-secondary pub-btn-sm"
                                  onClick={() => openEditWorkModal(w)}
                                >
                                  Editar obra
                                </button>
                                {w.status === "WITHDRAWN" ? (
                                  <span className="pub-withdrawn-tag">
                                    Retirado
                                  </span>
                                ) : (
                                  !["DRAFT", "WITHDRAWN"].includes(w.status) && (
                                    <button
                                      type="button"
                                      className="pub-secondary danger pub-btn-sm"
                                      onClick={() =>
                                        setWithdrawTarget({
                                          kind: "work",
                                          work: w,
                                        })
                                      }
                                    >
                                      Retirar
                                    </button>
                                  )
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
      ) : (
        /* ================= WORKSPACE DE OBRA SELECCIONADA ================= */
        <div className="pub-workspace">
          <div className="pub-workspace-bar">
            <button
              type="button"
              className="pub-secondary pub-back-btn"
              onClick={() => {
                setWorkId("");
                setChapterId("");
                setDraftPages(null);
                setUndoPages(null);
                setPreview(false);
              }}
            >
              <ArrowLeft size={16} aria-hidden="true" />
              <span>Todas las obras</span>
            </button>
            <div className="pub-workspace-bar-actions">
              <button
                type="button"
                className="pub-secondary"
                onClick={() => openEditWorkModal(work)}
              >
                <Pencil size={15} aria-hidden="true" />
                Editar obra
              </button>
              <button
                type="button"
                className="pub-primary"
                disabled={work.status === "WITHDRAWN"}
                onClick={() => openCreateChapterModal(work)}
              >
                <Plus size={16} aria-hidden="true" />
                Subir capítulo
              </button>
            </div>
          </div>

          <div className="pub-layout">
            <aside className="pub-sidebar">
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

              <div className="pub-chapter-head">
                <h2>Capítulos ({work.chapters.length})</h2>
                <button
                  type="button"
                  aria-label="Subir capítulo"
                  onClick={() => openCreateChapterModal(work)}
                  disabled={work.status === "WITHDRAWN"}
                >
                  <Plus size={18} />
                </button>
              </div>

              <div className="pub-chapter-list">
                {work.chapters.map((c) => {
                  const live = getChapterLiveStatus(c);
                  return (
                    <button
                      type="button"
                      className={`pub-chapter ${
                        chapterId === c.id ? "selected" : ""
                      }`}
                      key={c.id}
                      onClick={() => {
                        setChapterId(c.id);
                        setPreview(false);
                        setDraftPages(null);
                        setUndoPages(null);
                      }}
                    >
                      <span className="pub-chapter-name">
                        Cap. {c.number}
                        {c.title ? ` · ${c.title}` : ""}
                      </span>
                      <span className="pub-chapter-sub">
                        <small className={`pub-live-pill is-${live.tone}`}>
                          {(live.tone === "queued" ||
                            live.tone === "processing") && (
                            <LoaderCircle
                              size={11}
                              className="pub-spin"
                              aria-hidden="true"
                            />
                          )}
                          {live.label}
                        </small>
                        <small className="pub-chapter-pages">
                          {formatPagesCount(c.pages.length)}
                        </small>
                      </span>
                    </button>
                  );
                })}
                {work.chapters.length === 0 && (
                  <p className="pub-muted">
                    Aún no hay capítulos. Usa + para subir el primero.
                  </p>
                )}
              </div>
            </aside>

            <section className="pub-editor">
              {!chapter ? (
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
                        if (work.status === "WITHDRAWN" || uploadingCover)
                          return;
                        const droppedFile = e.dataTransfer.files?.[0] ?? null;
                        if (droppedFile)
                          void handleUpdateWorkCover(droppedFile);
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
                          <span className="pub-status">
                            {work.contentRating}
                          </span>
                        )}
                        <span
                          className={`pub-status ${workStatusTone(work.status)}`}
                        >
                          {stateLabel[work.status] ?? work.status}
                        </span>
                        <span className="pub-status">
                          {work.downloadsEnabled
                            ? "Descargas activas"
                            : "Solo lectura"}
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
                          onClick={() => openCreateChapterModal(work)}
                        >
                          <Upload size={16} aria-hidden="true" />
                          Subir capítulo
                        </button>
                        <button
                          type="button"
                          className="pub-secondary"
                          onClick={() => openEditWorkModal(work)}
                        >
                          <Pencil size={16} aria-hidden="true" />
                          Editar obra
                        </button>
                        {!["DRAFT", "WITHDRAWN"].includes(work.status) && (
                          <button
                            type="button"
                            className="pub-secondary danger"
                            onClick={() =>
                              setWithdrawTarget({ kind: "work", work })
                            }
                          >
                            Retirar obra
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="pub-work-chapters">
                    <div className="pub-work-chapters-head">
                      <div>
                        <h3>Lista de capítulos</h3>
                        <span>{formatPublishedChaptersSummary(work)}</span>
                      </div>
                    </div>

                    {work.chapters.length === 0 ? (
                      <div className="pub-chapters-empty">
                        <p>
                          Esta obra aún no tiene capítulos. Crea el primero para
                          importar páginas en PDF, imágenes o .cbz / .zip.
                        </p>
                        <button
                          type="button"
                          className="pub-secondary"
                          disabled={work.status === "WITHDRAWN"}
                          onClick={() => openCreateChapterModal(work)}
                        >
                          <Plus size={16} aria-hidden="true" />
                          Subir primer capítulo
                        </button>
                      </div>
                    ) : (
                      <div className="pub-chapter-rows">
                        {work.chapters.map((c) => {
                          const live = getChapterLiveStatus(c);
                          return (
                            <div className="pub-chapter-row" key={c.id}>
                              <div className="pub-chapter-row-main">
                                <strong>
                                  Cap. {c.number}
                                  {c.title ? ` · ${c.title}` : ""}
                                </strong>
                                <div className="pub-chapter-row-meta">
                                  <span
                                    className={`pub-live-pill is-${live.tone}`}
                                  >
                                    {(live.tone === "queued" ||
                                      live.tone === "processing") && (
                                      <LoaderCircle
                                        size={12}
                                        className="pub-spin"
                                        aria-hidden="true"
                                      />
                                    )}
                                    {live.label}
                                  </span>
                                  {live.hasPendingCorrection && (
                                    <span className="pub-live-pill is-ready">
                                      Corrección en curso
                                    </span>
                                  )}
                                  <span className="pub-muted-sm">
                                    {formatPagesCount(c.pages.length)}
                                  </span>
                                </div>
                              </div>
                              <div className="pub-chapter-row-actions">
                                <button
                                  type="button"
                                  className="pub-secondary pub-btn-sm"
                                  onClick={() => {
                                    setChapterId(c.id);
                                    setPreview(false);
                                    setDraftPages(null);
                                    setUndoPages(null);
                                  }}
                                >
                                  Gestionar
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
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
                      <div className="pub-chapter-title-badges">
                        {chapterLiveStatus && (
                          <span
                            className={`pub-live-pill is-${chapterLiveStatus.tone}`}
                          >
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
                          {stateLabel[chapter.revisionStatus] ??
                            chapter.revisionStatus}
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
                          onClick={() =>
                            setWithdrawTarget({ kind: "chapter", chapter })
                          }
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
                        className={`pub-upload${
                          chapterUploadDrag ? " is-drag-over" : ""
                        }`}
                        onDragOver={(e) => {
                          e.preventDefault();
                          if (progress === null) setChapterUploadDrag(true);
                        }}
                        onDragLeave={(e) => {
                          if (
                            !e.currentTarget.contains(e.relatedTarget as Node)
                          ) {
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
                            <button
                              type="button"
                              onClick={() => void retry()}
                            >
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
                          onClick={() =>
                            void action(() => savePages(draftPages))
                          }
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
                            if (
                              !e.currentTarget.contains(e.relatedTarget as Node)
                            ) {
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
                                  type="button"
                                  disabled={!i}
                                  aria-label={
                                    "Mover página " + (i + 1) + " arriba"
                                  }
                                  onClick={() => move(i, i - 1)}
                                >
                                  <ArrowUp size={16} />
                                </button>
                                <button
                                  type="button"
                                  disabled={i === pages.length - 1}
                                  aria-label={
                                    "Mover página " + (i + 1) + " abajo"
                                  }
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
        </div>
      )}

      {form && (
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
                    const file = e.dataTransfer.files?.[0] ?? null;
                    if (file) selectModalCover(file);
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
                    <div className="pub-cover-drop-actions">
                      <button
                        type="button"
                        className="pub-secondary"
                        onClick={() => modalCoverInput.current?.click()}
                      >
                        <Upload size={15} />
                        {modalDisplayedCover
                          ? "Cambiar portada"
                          : "Elegir portada"}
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
                        !(
                          CONTENT_RATING_OPTIONS as readonly string[]
                        ).includes(editingWork.contentRating) && (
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
                type="button"
                className="pub-secondary"
                onClick={() => setConfirm(false)}
              >
                Revisar
              </button>
              <button
                type="button"
                className="pub-primary"
                onClick={() => void publish()}
              >
                Confirmar y publicar
              </button>
            </div>
          </section>
        </div>
      )}

      {withdrawTarget && (
        <div className="pub-modal-backdrop">
          <section className="pub-modal" role="dialog" aria-modal="true">
            <h2>Confirmar retirada</h2>
            <p>
              {withdrawTarget.kind === "chapter"
                ? `El capítulo ${withdrawTarget.chapter.number} dejará de estar disponible para nuevas lecturas.`
                : `La obra "${withdrawTarget.work.title}" y sus capítulos publicados dejarán de estar disponibles para nuevas lecturas.`}
            </p>
            <div>
              <button
                type="button"
                className="pub-secondary"
                onClick={() => setWithdrawTarget(null)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="pub-primary"
                onClick={() => void confirmWithdraw()}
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
