"use client";

import { useEffect, useState } from "react";
import { CalendarClock, X } from "lucide-react";
import { sileo } from "sileo";
import { request } from "./api";
import { type Chapter } from "./types";

function toLocalDateTimeInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function defaultFutureInput(): string {
  const next = new Date(Date.now() + 60 * 60 * 1000);
  next.setSeconds(0, 0);
  return toLocalDateTimeInput(next);
}

function formatScheduled(iso: string, timezone?: string | null): string {
  try {
    return new Intl.DateTimeFormat("es", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: timezone || undefined,
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleString("es");
  }
}

export function SchedulePublishPanel({
  chapter,
  workWithdrawn,
  hasUnsavedChanges,
  onUpdated,
}: {
  chapter: Chapter;
  workWithdrawn: boolean;
  hasUnsavedChanges: boolean;
  onUpdated: () => Promise<void> | void;
}) {
  const [value, setValue] = useState(() =>
    chapter.scheduledAt
      ? toLocalDateTimeInput(new Date(chapter.scheduledAt))
      : defaultFutureInput(),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (chapter.scheduledAt) {
      setValue(toLocalDateTimeInput(new Date(chapter.scheduledAt)));
    }
  }, [chapter.scheduledAt, chapter.revisionId]);

  const canSchedule =
    !workWithdrawn &&
    !hasUnsavedChanges &&
    Boolean(chapter.revisionId) &&
    chapter.revisionStatus === "READY" &&
    chapter.pages.length > 0;

  if (!canSchedule && !chapter.scheduledAt) {
    return null;
  }

  async function handleSchedule(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!chapter.revisionId) return;
    setError("");
    setNotice("");
    const parsed = new Date(value);
    if (!Number.isFinite(parsed.getTime()) || parsed.getTime() <= Date.now()) {
      setError("Elige una fecha y hora futura.");
      return;
    }
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    setBusy(true);
    try {
      const result = await request<{
        revisionId: string;
        scheduledAt: string;
        timezone: string;
      }>(`/chapters/${encodeURIComponent(chapter.id)}/schedule`, {
        method: "POST",
        body: JSON.stringify({
          revisionId: chapter.revisionId,
          version: chapter.version,
          scheduledAt: parsed.toISOString(),
          timezone,
        }),
      });
      const msg = `Publicación programada para el ${formatScheduled(result.scheduledAt, result.timezone)}.`;
      setNotice(msg);
      sileo.success({ title: "Publicación programada" });
      await onUpdated();
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : "No se pudo programar la publicación.";
      setError(msg);
      sileo.error({ title: msg });
    } finally {
      setBusy(false);
    }
  }

  async function handleCancel() {
    if (!chapter.revisionId) return;
    setError("");
    setNotice("");
    setBusy(true);
    try {
      await request<{ revisionId: string; scheduledAt: null }>(
        `/chapters/${encodeURIComponent(chapter.id)}/schedule?revisionId=${encodeURIComponent(chapter.revisionId)}`,
        { method: "DELETE" },
      );
      const msg = "Programación cancelada.";
      setNotice(msg);
      sileo.info({ title: msg });
      await onUpdated();
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : "No se pudo cancelar la programación.";
      setError(msg);
      sileo.error({ title: msg });
    } finally {
      setBusy(false);
    }
  }

  const inputId = `schedule-publish-${chapter.id}`;

  return (
    <section
      className="mt-4 rounded-[14px] border border-white/10 bg-[#171620] p-3.5"
      aria-label="Programación de publicación"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-[#f4f1fc]">
          <CalendarClock size={16} className="text-accent" aria-hidden="true" />
          <span>Programar publicación</span>
        </div>
        {chapter.scheduledAt && (
          <span className="pub-live-pill is-ready">
            Programado:{" "}
            {formatScheduled(chapter.scheduledAt, chapter.scheduledTimezone)}
          </span>
        )}
      </div>

      {chapter.scheduledAt && (
        <p className="mt-2 text-xs text-[#b4aec4]">
          Zona horaria: {chapter.scheduledTimezone || "UTC"}. El trabajador
          publicará automáticamente esta revisión cuando llegue la hora.
        </p>
      )}

      <form
        className="mt-3 flex flex-wrap items-end gap-2"
        onSubmit={(event) => void handleSchedule(event)}
      >
        <label
          className="grid min-w-[210px] flex-1 gap-1 text-xs text-[#b4aec4]"
          htmlFor={inputId}
        >
          <span>Fecha y hora (tu zona horaria)</span>
          <input
            id={inputId}
            type="datetime-local"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            disabled={busy || !canSchedule}
            className="min-h-11 rounded-lg border border-white/15 bg-[#111018] px-3 text-sm text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-300 disabled:opacity-50"
          />
        </label>
        <button
          type="submit"
          className="pub-secondary min-h-11"
          disabled={busy || !canSchedule || !value}
        >
          <CalendarClock size={15} aria-hidden="true" />
          {chapter.scheduledAt ? "Reprogramar" : "Programar"}
        </button>
        {chapter.scheduledAt && (
          <button
            type="button"
            className="pub-secondary min-h-11"
            disabled={busy || workWithdrawn}
            onClick={() => void handleCancel()}
          >
            <X size={15} aria-hidden="true" />
            Cancelar
          </button>
        )}
      </form>

      {hasUnsavedChanges && (
        <p className="mt-2 text-xs text-amber-200">
          Guarda los cambios de páginas antes de programar la publicación.
        </p>
      )}
      {notice && (
        <p className="mt-2 text-xs text-emerald-300" role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className="mt-2 text-xs text-rose-300" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
