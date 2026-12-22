"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Bell, Check, LoaderCircle, RotateCw, X } from "lucide-react";
import { fetchJson } from "@/lib/http";

type NotificationItem = {
  id: string;
  workTitle: string;
  number: string;
  title: string | null;
  publishedAt: string;
  read: boolean;
};

type NotificationResponse = {
  unread: number;
  total: number;
  items: NotificationItem[];
};

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<NotificationResponse>({
    unread: 0,
    total: 0,
    items: [],
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const requestId = useRef(0);
  const [markingAll, setMarkingAll] = useState(false);

  const load = useCallback(async () => {
    const current = ++requestId.current;
    setLoading(true);
    setError("");
    try {
      const response = await fetchJson<NotificationResponse>(
        "/api/library/notifications?limit=20&offset=0",
      );
      if (current === requestId.current) setData(response);
    } catch (err) {
      if (current !== requestId.current) return;
      setError(
        err instanceof Error
          ? err.message
          : "No se pudieron cargar las notificaciones.",
      );
    } finally {
      if (current === requestId.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 60_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
      if (event.key !== "Tab") return;
      const dialog = dialogRef.current;
      const controls = dialog?.querySelectorAll<HTMLElement>(
        "a[href], button:not(:disabled)",
      );
      if (!controls?.length) return;
      if (
        event.shiftKey &&
        (document.activeElement === dialog ||
          document.activeElement === controls[0])
      ) {
        event.preventDefault();
        controls[controls.length - 1].focus();
      } else if (
        !event.shiftKey &&
        document.activeElement === controls[controls.length - 1]
      ) {
        event.preventDefault();
        controls[0].focus();
      }
    };
    document.addEventListener("keydown", onKey);
    dialogRef.current?.focus();
    const button = trigger.current;
    return () => {
      document.removeEventListener("keydown", onKey);
      button?.focus({ preventScroll: true });
    };
  }, [open]);

  async function markRead(id: string) {
    try {
      await fetchJson(
        `/api/library/notifications/${encodeURIComponent(id)}/read`,
        { method: "PUT" },
      );
      setData((prev) => ({
        ...prev,
        unread: Math.max(
          0,
          prev.unread -
            (prev.items.find((item) => item.id === id)?.read ? 0 : 1),
        ),
        items: prev.items.map((item) =>
          item.id === id ? { ...item, read: true } : item,
        ),
      }));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "No se pudo marcar como leída.",
      );
    }
  }

  async function markAll() {
    setMarkingAll(true);
    try {
      await fetchJson("/api/library/notifications/read-all", { method: "PUT" });
      await load();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No se pudieron marcar como leídas.",
      );
    } finally {
      setMarkingAll(false);
    }
  }

  return (
    <div className="relative">
      <button
        type="button"
        className="relative flex size-11 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-[#eee8ff] hover:border-violet-400/50 hover:bg-violet-500/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-400"
        aria-label={`Notificaciones${data.unread ? `, ${data.unread} sin leer` : ""}`}
        aria-expanded={open}
        ref={trigger}
        aria-controls={open ? "notification-dialog" : undefined}
        onClick={() => setOpen((value) => !value)}
      >
        <Bell size={18} aria-hidden="true" />
        {data.unread > 0 && (
          <span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-violet-500 px-1 text-center text-[10px] font-bold leading-5 text-white">
            {data.unread > 99 ? "99+" : data.unread}
          </span>
        )}
      </button>
      {open && (
        <div
          className="fixed inset-0 z-50 bg-black/50 sm:absolute sm:inset-auto sm:right-0 sm:top-12 sm:w-[min(24rem,calc(100vw-2rem))] sm:bg-transparent"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setOpen(false);
          }}
        >
          <section
            id="notification-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="notification-title"
            tabIndex={-1}
            ref={dialogRef}
            className="absolute inset-x-0 bottom-0 max-h-[80vh] overflow-auto rounded-t-2xl border border-white/10 bg-[#171521] p-4 shadow-2xl sm:static sm:max-h-[min(32rem,80vh)] sm:rounded-2xl"
          >
            <header className="mb-3 flex items-center justify-between">
              <h2
                id="notification-title"
                className="m-0 text-base font-bold text-white"
              >
                Notificaciones
              </h2>
              <div className="flex gap-1">
                {data.unread > 0 && (
                  <button
                    type="button"
                    onClick={() => void markAll()}
                    disabled={markingAll}
                    className="min-h-11 rounded-lg px-2 py-1 text-xs text-violet-200 hover:bg-white/10"
                  >
                    Marcar todas
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Cerrar notificaciones"
                  onClick={() => setOpen(false)}
                  className="size-11 shrink-0 rounded-lg p-2 text-white/70 hover:bg-white/10"
                >
                  <X size={16} />
                </button>
              </div>
            </header>
            {error && (
              <div
                role="alert"
                className="mb-3 rounded-lg border border-rose-400/30 bg-rose-950/40 p-3 text-sm text-rose-100"
              >
                {error}
                <button
                  type="button"
                  onClick={() => void load()}
                  className="ml-2 inline-flex items-center gap-1 underline"
                >
                  <RotateCw size={13} />
                  Reintentar
                </button>
              </div>
            )}
            {loading && (
              <p className="flex items-center gap-2 text-sm text-white/60">
                <LoaderCircle className="animate-spin" size={15} />
                Cargando…
              </p>
            )}
            {!loading && !error && data.items.length === 0 && (
              <p className="py-6 text-center text-sm text-white/55">
                Aún no hay notificaciones.
              </p>
            )}
            <ul className="m-0 grid list-none gap-2 p-0">
              {data.items.map((item) => (
                <li
                  key={item.id}
                  className={`rounded-xl border p-3 ${item.read ? "border-white/5 bg-white/[0.02]" : "border-violet-400/25 bg-violet-500/[0.08]"}`}
                >
                  <div className="flex items-start gap-3">
                    <a
                      href={`/leer/${encodeURIComponent(item.id)}`}
                      onClick={() => {
                        if (!item.read) void markRead(item.id);
                        setOpen(false);
                      }}
                      className="grid min-h-11 min-w-0 flex-1 gap-1 wrap-anywhere text-sm text-white hover:text-violet-200"
                    >
                      <span className="block font-semibold">
                        {item.workTitle}
                      </span>
                      <span className="text-white/65">
                        Capítulo {item.number}
                        {item.title ? ` · ${item.title}` : ""}
                      </span>
                      <time
                        className="mt-1 block text-xs text-white/65"
                        dateTime={item.publishedAt}
                      >
                        {new Date(item.publishedAt).toLocaleDateString("es-CL")}
                      </time>
                    </a>
                    {!item.read && (
                      <button
                        type="button"
                        aria-label={`Marcar capítulo ${item.number} como leído`}
                        onClick={() => void markRead(item.id)}
                        className="size-11 shrink-0 rounded-lg p-2 text-violet-200 hover:bg-violet-400/15"
                      >
                        <Check size={16} />
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </div>
  );
}
