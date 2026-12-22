"use client";
import { useEffect, useState } from "react";
import { Cookie, Settings2, X } from "lucide-react";

type ConsentState = {
  essential: true;
  preferences: boolean;
  decidedAt: string;
};

const STORAGE_KEY = "kornhwa:cookie-consent:v1";

function readConsent(): ConsentState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ConsentState>;
    if (parsed.essential !== true || typeof parsed.preferences !== "boolean") {
      return null;
    }
    return {
      essential: true,
      preferences: parsed.preferences,
      decidedAt:
        typeof parsed.decidedAt === "string"
          ? parsed.decidedAt
          : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function CookieBanner() {
  const [visible, setVisible] = useState(false);
  const [configuring, setConfiguring] = useState(false);
  const [preferences, setPreferences] = useState(true);

  useEffect(() => {
    if (!readConsent()) {
      setVisible(true);
    }
  }, []);

  function save(allowPreferences: boolean) {
    const payload: ConsentState = {
      essential: true,
      preferences: allowPreferences,
      decidedAt: new Date().toISOString(),
    };
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignorar si el almacenamiento local está bloqueado.
    }
    setVisible(false);
    setConfiguring(false);
  }

  if (!visible) return null;

  return (
    <aside
      role="region"
      aria-label="Preferencias de cookies"
      className="fixed right-4 bottom-4 left-4 z-40 mx-auto w-[min(100%-32px,760px)] rounded-[18px] border border-white/15 bg-[#15141ef5] p-4 shadow-[0_18px_50px_#0009] backdrop-blur-md max-[911px]:bottom-[76px] max-[641px]:p-3 max-h-[calc(100dvh-96px)] overflow-y-auto"
    >
      <div className="flex flex-wrap items-start gap-3">
        <span className="mt-0.5 flex max-[641px]:hidden size-9 flex-none items-center justify-center rounded-[10px] border border-[#57417f] bg-[#261f3a] text-accent">
          <Cookie size={17} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1 grid gap-1">
          <strong className="font-display text-[15px] font-extrabold text-[#f4f1fc]">
            Cookies y privacidad
          </strong>
          <p className="m-0 max-w-none text-[13px] leading-[1.5] text-[#c0bacf]">
            Usamos cookies para proteger tu sesión. Con tu permiso, guardamos
            tus ajustes de lectura en este dispositivo. Sin publicidad ni
            rastreo de terceros.
          </p>
        </div>
        {configuring && (
          <button
            type="button"
            className="flex size-11 flex-none items-center justify-center rounded-[8px] border border-white/15 text-[#c5c0d4] hover:border-accent hover:text-accent"
            aria-label="Cerrar configuración de cookies"
            onClick={() => setConfiguring(false)}
          >
            <X size={15} />
          </button>
        )}
      </div>

      {configuring && (
        <div className="mt-3 grid gap-2.5 rounded-[12px] border border-white/10 bg-[#100f17] p-3 text-[13px]">
          <div className="flex items-start justify-between gap-3">
            <div>
              <strong className="block text-[#f4f1fc]">Esenciales</strong>
              <span className="text-[12px] text-[#9e99b0]">
                Necesarias para la sesión, seguridad y funcionamiento básico.
              </span>
            </div>
            <span className="flex-none rounded-full border border-[#3d6c58] bg-[#1d3128] px-2.5 py-0.5 text-[11px] font-semibold text-[#d7ffea]">
              Siempre activas
            </span>
          </div>
          <label className="flex cursor-pointer items-start justify-between gap-3 border-t border-white/10 pt-2.5">
            <div>
              <strong className="block text-[#f4f1fc]">
                Preferencias del lector
              </strong>
              <span className="text-[12px] text-[#9e99b0]">
                Guarda ancho, fondo, separación y dirección de lectura en este
                dispositivo.
              </span>
            </div>
            <input
              type="checkbox"
              checked={preferences}
              onChange={(e) => setPreferences(e.target.checked)}
              className="mt-1 size-4 accent-[#7946e8]"
            />
          </label>
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-end gap-2 max-[641px]:grid max-[641px]:grid-cols-2 max-[641px]:[&>button]:px-1 max-[641px]:[&>button:first-child]:col-span-2">
        {configuring ? (
          <button
            type="button"
            className="primary min-h-10 px-4 text-[13px]"
            onClick={() => save(preferences)}
          >
            Guardar preferencias
          </button>
        ) : (
          <button
            type="button"
            className="secondary min-h-11 px-3.5 max-[641px]:bg-transparent text-[13px]"
            onClick={() => setConfiguring(true)}
          >
            <Settings2 size={15} />
            Configurar
          </button>
        )}
        <button
          type="button"
          className="secondary min-h-10 px-3.5 text-[13px]"
          onClick={() => save(false)}
        >
          Solo esenciales
        </button>
        <button
          type="button"
          className="primary min-h-10 px-4 text-[13px]"
          onClick={() => save(true)}
        >
          Aceptar todas
        </button>
      </div>
    </aside>
  );
}
