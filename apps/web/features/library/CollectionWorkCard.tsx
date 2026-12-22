"use client";

import { BookOpen, StickyNote, Trash2 } from "lucide-react";
import { CollectionEntry, CollectionStatus } from "@/features/catalog/types";
import {
  COLLECTION_STATUS_OPTIONS,
  WORK_STATUS_LABELS,
  WORK_TYPE_LABELS,
} from "@/features/catalog/labels";
import { workCover } from "@/features/catalog/covers";

export function CollectionWorkCard({
  entry,
  busy,
  selected,
  note,
  onSelect,
  onNoteChange,
  onSaveNote,
  onStatusChange,
  onRemove,
}: {
  entry: CollectionEntry;
  busy: boolean;
  selected: boolean;
  note: string;
  onSelect: () => void;
  onNoteChange: (value: string) => void;
  onSaveNote: () => void;
  onStatusChange: (status: CollectionStatus) => void;
  onRemove: () => void;
}) {
  const typeLabel = WORK_TYPE_LABELS[entry.work.type] ?? entry.work.type;
  const workStatusLabel =
    WORK_STATUS_LABELS[entry.work.status] ?? entry.work.status;
  const totalChapters = entry.chapterCount ?? 0;
  const readChaptersCount = entry.readCount ?? 0;
  const progressPct =
    totalChapters > 0
      ? Math.min(100, Math.round((readChaptersCount / totalChapters) * 100))
      : 0;
  const targetChapter =
    entry.nextUnreadChapter ??
    (entry.progress?.chapterId
      ? { id: entry.progress.chapterId, number: "" }
      : entry.work.latestChapter);
  const readHref = targetChapter
    ? "/leer/" + targetChapter.id
    : "/obra/" + entry.workId;
  const readLabel = entry.nextUnreadChapter
    ? readChaptersCount > 0 || entry.progress?.chapterId
      ? `Continuar Cap. ${entry.nextUnreadChapter.number}`
      : `Leer Cap. ${entry.nextUnreadChapter.number}`
    : entry.progress?.chapterId
      ? "Continuar"
      : entry.work.latestChapter?.id
        ? "Leer"
        : "Ver obra";
  const chapterPositionPct =
    entry.progress?.chapterId &&
    Number.isFinite(Number(entry.progress.position))
      ? Math.max(
          0,
          Math.min(100, Math.round(Number(entry.progress.position) * 100)),
        )
      : null;

  return (
    <article className="lib-collection-card">
      <div className="flex flex-col items-center gap-2">
        <input
          type="checkbox"
          aria-label={`Seleccionar ${entry.work.title}`}
          checked={selected}
          onChange={onSelect}
          className="size-4 accent-violet-400"
        />
        <a className="lib-collection-cover" href={"/obra/" + entry.workId}>
          {(entry.work.coverUrl || entry.work.cover) && (
            <img
              loading="lazy"
              src={workCover(entry.work)}
              alt={entry.work.title}
            />
          )}
        </a>
      </div>
      <div className="lib-collection-body flex-1 min-w-0 flex flex-col gap-2">
        <a className="lib-collection-title" href={"/obra/" + entry.workId}>
          {entry.work.title}
        </a>
        <div className="lib-collection-meta text-[12px] text-[#b8b3c6] flex flex-wrap gap-1.5">
          <span>{typeLabel}</span>
          {workStatusLabel && <span>· {workStatusLabel}</span>}
          {entry.work.latestChapter && (
            <span>· Cap. {entry.work.latestChapter.number}</span>
          )}
        </div>
        {totalChapters > 0 && (
          <div className="lib-progress-wrap">
            <div className="lib-progress-text flex justify-between text-[12px] text-[#a9a3bc]">
              <span>
                Capítulos: {readChaptersCount} / {totalChapters}
              </span>
              <span>{progressPct}%</span>
            </div>
            <div
              className="lib-progress-bar"
              role="progressbar"
              aria-valuenow={progressPct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={`Capítulos completados de ${entry.work.title}`}
            >
              <div
                className="lib-progress-fill"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            {chapterPositionPct !== null && (
              <>
                <div className="mt-1 flex justify-between text-[11px] text-emerald-300/90">
                  <span>Posición en capítulo actual</span>
                  <span>{chapterPositionPct}%</span>
                </div>
                <div
                  className="h-1 w-full overflow-hidden rounded-full bg-[#1e2624]"
                  role="progressbar"
                  aria-valuenow={chapterPositionPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`Posición actual en capítulo de ${entry.work.title}`}
                >
                  <div
                    className="h-full rounded-full bg-emerald-400"
                    style={{ width: `${chapterPositionPct}%` }}
                  />
                </div>
              </>
            )}
          </div>
        )}
        <details className="text-xs text-[#b8b3c6]">
          <summary className="flex cursor-pointer items-center gap-1.5 py-1 hover:text-white">
            <StickyNote size={13} aria-hidden="true" />
            {entry.note ? "Ver nota privada" : "Añadir nota privada"}
          </summary>
          <div className="mt-1.5 grid gap-1.5">
            <textarea
              rows={2}
              maxLength={1000}
              aria-label={`Nota privada de ${entry.work.title}`}
              placeholder="Escribe una nota privada…"
              value={note}
              onChange={(e) => onNoteChange(e.target.value)}
              className="w-full rounded-lg border border-white/15 bg-[#111018] p-2 text-xs text-white"
            />
            <button
              type="button"
              className="secondary min-h-9 justify-center text-xs"
              disabled={busy}
              onClick={onSaveNote}
            >
              Guardar nota
            </button>
          </div>
        </details>
        <div className="lib-collection-controls">
          <select
            aria-label={`Estado de ${entry.work.title}`}
            value={entry.status}
            disabled={busy}
            onChange={(e) => onStatusChange(e.target.value as CollectionStatus)}
          >
            {COLLECTION_STATUS_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <div className="lib-collection-actions">
            <a className="primary" href={readHref}>
              <BookOpen size={15} />
              {readLabel}
            </a>
            <button
              type="button"
              className="secondary"
              disabled={busy}
              aria-label={`Quitar ${entry.work.title} de mi lista`}
              title="Quitar de la lista (tu progreso se conserva)"
              onClick={onRemove}
            >
              <Trash2 size={15} />
              Quitar
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}
