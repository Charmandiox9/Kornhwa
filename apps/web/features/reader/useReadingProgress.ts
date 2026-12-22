"use client";
import { useCallback, useRef, useState } from "react";
import type {
  ChapterDetail,
  LibraryWorkState,
  ReadingProgress,
} from "@/features/catalog/types";
import { ApiError, fetchJson } from "@/lib/http";
import { sileo } from "sileo";

export type Point = { index: number; offset: number };
export function locate(
  chapter: ChapterDetail,
  progress?: ReadingProgress | null,
): Point | null {
  if (progress?.chapterId !== chapter.id) return null;
  const index = chapter.pages.findIndex(
    (page) => page.stableId && page.stableId === progress.pageId,
  );
  if (index < 0) return null;
  return { index, offset: Number(progress.pageOffset) || 0 };
}

export function useReadingProgress(
  chapter: ChapterDetail,
  library?: LibraryWorkState,
) {
  const [isRead, setRead] = useState(
    () => library?.readChapterIds.includes(chapter.id) ?? false,
  );
  const [markingRead, setMarkingRead] = useState(false);
  const [progressError, setProgressError] = useState("");
  const [conflict, setConflict] = useState<{
    remote: ReadingProgress | null;
  } | null>(null);
  const paused = useRef(false);
  const saved = useRef(library?.progress ?? null);
  const queued = useRef<Point | null>(null);
  const saving = useRef(false);
  const marked = useRef(isRead);

  const markChapterRead = useCallback(
    async (manual = false) => {
      if (!library || (!manual && marked.current) || markingRead) return;
      marked.current = true;
      setMarkingRead(true);
      try {
        const response = await fetchJson<{ read: boolean }>(
          "/api/library/read/" + encodeURIComponent(chapter.id),
          { method: manual && isRead ? "DELETE" : "POST" },
        );
        setRead(response.read);
        if (manual)
          sileo.success({
            title: response.read
              ? "Capítulo marcado como leído"
              : "Capítulo desmarcado",
          });
      } catch {
        sileo.error({
          title: "No se pudo actualizar el capítulo. Inténtalo de nuevo.",
        });
      } finally {
        setMarkingRead(false);
      }
    },
    [chapter.id, library, isRead, markingRead],
  );

  // Solo una escritura en vuelo. Los desplazamientos intermedios se sustituyen por el último.
  const save = useCallback(
    async (point: Point) => {
      if (!library || paused.current) return;
      queued.current = point;
      if (saving.current) return;
      saving.current = true;
      try {
        while (queued.current) {
          const { index, offset }: Point = queued.current;
          queued.current = null;
          const pageId = chapter.pages[index]?.stableId;
          const pageOffset = Number(offset.toFixed(5));
          const last = saved.current;
          if (
            !pageId ||
            (last?.chapterId === chapter.id &&
              last.pageId === pageId &&
              Number(last.pageOffset ?? 0) === pageOffset)
          )
            continue;
          try {
            saved.current = await fetchJson<ReadingProgress>(
              "/api/library/progress/" + encodeURIComponent(chapter.work.id),
              {
                method: "PUT",
                keepalive: true,
                body: JSON.stringify({
                  chapterId: chapter.id,
                  pageId,
                  pageOffset,
                  position:
                    chapter.pages.length === 1
                      ? 1
                      : index / (chapter.pages.length - 1),
                  version: last?.version ?? 0,
                }),
              },
            );
            setProgressError("");
          } catch (error) {
            if (error instanceof ApiError && error.status === 409) {
              paused.current = true;
              queued.current = null;
              const remote =
                (error.body.current as ReadingProgress | null) ?? null;
              saved.current = remote;
              setConflict({ remote });
              break;
            }
            setProgressError(
              "No se pudo guardar la lectura. Comprueba tu conexión.",
            );
          }
        }
      } finally {
        saving.current = false;
      }
    },
    [chapter, library],
  );

  function resolve() {
    paused.current = false;
    setConflict(null);
  }
  return {
    save,
    conflict,
    resolve,
    progressError,
    setProgressError,
    isRead,
    markChapterRead,
    markingRead,
  };
}
