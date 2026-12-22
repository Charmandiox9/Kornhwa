"use client";
import { useState, useEffect, useCallback, useMemo } from "react";
import type {
  LibraryUser,
  WorkSummary,
  CollectionStatus,
  LibraryWorkState,
} from "./types";
import { COLLECTION_STATUS_LABELS } from "./labels";
import { fetchJson } from "@/lib/http";
import { sileo } from "sileo";

export function useWorkLibrary(
  id: string,
  user: LibraryUser | null,
  work: WorkSummary | undefined,
) {
  const [library, setLibrary] = useState<LibraryWorkState | null>(null);
  const [readVersion, setReadVersion] = useState(0);
  const [libraryError, setLibraryError] = useState("");
  const [savingCollection, setSavingCollection] = useState(false);
  const [collectionMessage, setCollectionMessage] = useState("");
  const [collectionError, setCollectionError] = useState("");
  const [togglingChapterIds, setTogglingChapterIds] = useState<string[]>([]);

  const loadLibrary = useCallback(
    async (workId: string, signal?: AbortSignal) => {
      setLibraryError("");
      try {
        const data = await fetchJson<LibraryWorkState>(
          `/api/library/works/${encodeURIComponent(workId)}`,
          {},
          signal,
        );
        if (!signal?.aborted) setLibrary(data);
      } catch (error: unknown) {
        if (signal?.aborted) return;
        setLibraryError(
          error instanceof Error
            ? error.message
            : "No se pudo cargar tu estado de seguimiento.",
        );
      }
    },
    [],
  );

  useEffect(() => {
    if (!user?.id || !id) {
      setLibrary(null);
      setLibraryError("");
      setCollectionError("");
      setCollectionMessage("");
      return;
    }
    const controller = new AbortController();
    void loadLibrary(id, controller.signal);
    return () => controller.abort();
  }, [id, user?.id, loadLibrary, readVersion]);

  async function handleCollectionChange(nextValue: string) {
    if (!work || !user) return;
    setCollectionError("");
    setCollectionMessage("");
    setSavingCollection(true);
    try {
      if (!nextValue) {
        await fetchJson<{ removed: boolean }>(
          `/api/library/collection/${encodeURIComponent(work.id)}`,
          { method: "DELETE" },
        );
        setLibrary((prev) => ({
          ...prev,
          collection: null,
          progress: prev?.progress ?? null,
          readChapterIds: prev?.readChapterIds ?? [],
        }));
        setCollectionMessage(
          "Quitado de Mis manhwas. Tu progreso de lectura se conserva.",
        );
        sileo.info({ title: "Quitado de Mis manhwas" });
      } else {
        const status = nextValue as CollectionStatus;
        const saved = await fetchJson<{
          workId: string;
          status: CollectionStatus;
          updatedAt: string;
        }>(`/api/library/collection/${encodeURIComponent(work.id)}`, {
          method: "PUT",
          body: JSON.stringify({ status }),
        });
        setLibrary((prev) => ({
          ...prev,
          collection: { status: saved.status, updatedAt: saved.updatedAt },
          progress: prev?.progress ?? null,
          readChapterIds: prev?.readChapterIds ?? [],
        }));
        const msg = `Guardado en Mis manhwas como «${COLLECTION_STATUS_LABELS[saved.status]}».`;
        setCollectionMessage(msg);
        sileo.success({ title: msg });
      }
    } catch (error: unknown) {
      const msg =
        error instanceof Error
          ? error.message
          : "No se pudo guardar el estado en tu lista.";
      setCollectionError(msg);
      sileo.error({ title: msg });
    } finally {
      setSavingCollection(false);
    }
  }

  async function handleToggleRead(chapterId: string, currentlyRead: boolean) {
    if (!user) return;
    setCollectionError("");
    setTogglingChapterIds((prev) =>
      prev.includes(chapterId) ? prev : [...prev, chapterId],
    );
    try {
      const response = await fetchJson<{ chapterId: string; read: boolean }>(
        `/api/library/read/${encodeURIComponent(chapterId)}`,
        { method: currentlyRead ? "DELETE" : "POST" },
      );
      setLibrary((prev) => {
        const existing = prev?.readChapterIds ?? [];
        const nextRead = response.read
          ? Array.from(new Set([...existing, chapterId]))
          : existing.filter((entry) => entry !== chapterId);
        return {
          ...prev,
          collection: prev?.collection ?? null,
          progress: prev?.progress ?? null,
          readChapterIds: nextRead,
        };
      });
      setReadVersion((version) => version + 1);
      sileo.success({
        title: response.read
          ? "Capítulo marcado como leído"
          : "Capítulo desmarcado",
      });
    } catch (error: unknown) {
      const msg =
        error instanceof Error
          ? error.message
          : "No se pudo actualizar el estado del capítulo.";
      setCollectionError(msg);
      sileo.error({ title: msg });
    } finally {
      setTogglingChapterIds((prev) =>
        prev.filter((item) => item !== chapterId),
      );
    }
  }

  async function handleMarkReadUpTo(chapterId: string) {
    if (!user) return;
    setCollectionError("");
    setTogglingChapterIds((prev) =>
      prev.includes(chapterId) ? prev : [...prev, chapterId],
    );
    try {
      const response = await fetchJson<{
        workId: string;
        chapterIds: string[];
        markedCount: number;
      }>(`/api/library/read-up-to/${encodeURIComponent(chapterId)}`, {
        method: "POST",
      });
      setLibrary((prev) => ({
        ...prev,
        collection: prev?.collection ?? null,
        progress: prev?.progress ?? null,
        readChapterIds: Array.from(
          new Set([...(prev?.readChapterIds ?? []), ...response.chapterIds]),
        ),
      }));
      setReadVersion((version) => version + 1);
      sileo.success({
        title: `Marcados ${response.markedCount} capítulos como leídos`,
      });
    } catch (error: unknown) {
      const msg =
        error instanceof Error
          ? error.message
          : "No se pudieron marcar los capítulos.";
      setCollectionError(msg);
      sileo.error({ title: msg });
    } finally {
      setTogglingChapterIds((prev) =>
        prev.filter((item) => item !== chapterId),
      );
    }
  }

  const readSet = useMemo(
    () => new Set(library?.readChapterIds ?? []),
    [library?.readChapterIds],
  );

  const progressChapter = useMemo(() => {
    if (!work || (!library?.progress?.chapterId && !readSet.size)) return null;
    const saved =
      library?.savedChapter === undefined
        ? work.chapters.find((c) => c.id === library?.progress?.chapterId)
        : library.savedChapter;
    if (saved && !readSet.has(saved.id)) return saved;
    const nextUnread =
      library?.nextUnreadChapter === undefined
        ? work.chapters.find((c) => !readSet.has(c.id))
        : library.nextUnreadChapter;
    return nextUnread ?? saved;
  }, [work, library, readSet]);

  return {
    library,
    libraryError,
    savingCollection,
    collectionMessage,
    collectionError,
    togglingChapterIds,
    readSet,
    progressChapter,
    loadLibrary,
    handleCollectionChange,
    handleToggleRead,
    handleMarkReadUpTo,
  };
}
