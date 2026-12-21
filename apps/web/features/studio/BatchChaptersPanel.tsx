"use client";
import { useState } from "react";
import { Layers } from "lucide-react";
import { request } from "./api";
import { sileo } from "sileo";

type BatchResult = {
  created: Array<{ id: string; number: string; title: string | null }>;
  skipped: Array<{ number: string; reason: string }>;
};

export function BatchChaptersPanel({
  workId,
  disabled,
  onCreated,
}: {
  workId: string;
  disabled: boolean;
  onCreated: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [raw, setRaw] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [summary, setSummary] = useState<BatchResult | null>(null);

  async function submit() {
    const lines = raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      setError("Escribe al menos un capítulo (uno por línea).");
      return;
    }
    const chapters = lines.map((line) => {
      const [numPart, ...titleParts] = line.split("|");
      const number = (numPart ?? "").trim();
      const title = titleParts.join("|").trim() || null;
      return { number, title };
    });

    setBusy(true);
    setError("");
    setSummary(null);
    try {
      const result = await request<BatchResult>(
        `/works/${encodeURIComponent(workId)}/chapters/batch`,
        {
          method: "POST",
          body: JSON.stringify({ chapters }),
        },
      );
      setSummary(result);
      sileo.success({
        title: `Creados ${result.created.length} capítulos`,
        ...(result.skipped.length > 0
          ? {
              description: `Omitidos por duplicado: ${result.skipped.map((s) => s.number).join(", ")}`,
            }
          : {}),
      });
      if (result.created.length > 0) {
        setRaw("");
        await onCreated();
      }
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : "No se pudieron crear los capítulos en lote.";
      setError(msg);
      sileo.error({ title: msg });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mb-3 rounded-[14px] border border-white/10 bg-[#171620] p-3">
      <button
        type="button"
        className="pub-secondary min-h-10"
        disabled={disabled}
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
      >
        <Layers size={15} />
        {open ? "Ocultar lote de capítulos" : "Crear capítulos en lote"}
      </button>
      {open && (
        <div className="mt-3 grid gap-2.5">
          <p className="m-0 text-[12px] text-[#b4aec4]">
            Un capítulo por línea con formato{" "}
            <code className="text-[#d7c3ff]">número | título opcional</code>{" "}
            (hasta 50 por lote).
          </p>
          <textarea
            aria-label="Lista de capítulos en lote"
            rows={4}
            placeholder={"1 | Prólogo\n2 | El despertar\n3"}
            value={raw}
            onChange={(e) => setRaw(e.target.value)}
            className="w-full rounded-[10px] border border-white/15 bg-[#111018] p-2.5 text-[13px] text-[#f4f1fc] outline-none focus:border-accent"
          />
          {error && (
            <p
              className="m-0 rounded-[8px] border border-[#7b3e50] bg-[#3a1f29] px-3 py-2 text-[13px] text-[#ffdce4]"
              role="alert"
            >
              {error}
            </p>
          )}
          {summary && (
            <p
              className="m-0 rounded-[8px] border border-[#3d6c58] bg-[#1d3128] px-3 py-2 text-[13px] text-[#d7ffea]"
              role="status"
            >
              Creados: {summary.created.length}
              {summary.skipped.length > 0
                ? ` · Omitidos por duplicado: ${summary.skipped.map((s) => s.number).join(", ")}`
                : ""}
            </p>
          )}
          <div>
            <button
              type="button"
              className="pub-primary min-h-10"
              disabled={busy || !raw.trim()}
              onClick={() => void submit()}
            >
              {busy ? "Creando borradores…" : "Crear borradores"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
