import { useCallback, useState } from "react";
import { fetchJson } from "@/lib/http";
import { sileo } from "sileo";

export function useLibraryTransfer({
  onNotice,
  onError,
  reload,
}: {
  onNotice: (message: string) => void;
  onError: (message: string) => void;
  reload: () => void;
}) {
  const [importing, setImporting] = useState(false);

  const handleExport = useCallback(async () => {
    onError("");
    try {
      const data = await fetchJson<Record<string, unknown>>(
        "/api/library/export",
      );
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "kornhwa-biblioteca.json";
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      sileo.success({ title: "Biblioteca exportada" });
    } catch (error: unknown) {
      const msg =
        error instanceof Error
          ? error.message
          : "No se pudo exportar tu biblioteca.";
      onError(msg);
      sileo.error({ title: msg });
    }
  }, [onError]);

  const handleImport = useCallback(
    async (file: File) => {
      if (importing) return;
      setImporting(true);
      onError("");
      onNotice("");
      let completed = 0;
      try {
        const parsed = JSON.parse(await file.text()) as {
          collection?: unknown;
          favorites?: unknown;
        };
        const collection = parsed?.collection ?? [];
        const favorites = parsed?.favorites ?? [];
        if (
          !Array.isArray(collection) ||
          !Array.isArray(favorites) ||
          (parsed?.collection == null && parsed?.favorites == null)
        ) {
          throw new Error("El archivo no contiene una biblioteca válida.");
        }
        const res = {
          importedCollection: 0,
          importedFavorites: 0,
          omittedCollection: 0,
          omittedFavorites: 0,
        };
        const total = Math.max(collection.length, favorites.length);
        for (let start = 0; start < total;) {
          let size = Math.min(100, total - start);
          let body: string;
          // Keep each request below the JSON parser limit, including UTF-8 notes.
          for (;;) {
            body = JSON.stringify({
              collection: collection.slice(start, start + size),
              favorites: favorites.slice(start, start + size),
            });
            if (new Blob([body]).size <= 90 * 1024) break;
            if (size === 1)
              throw new Error("Una entrada supera el tamaño permitido.");
            size = Math.ceil(size / 2);
          }
          const batch = await fetchJson<typeof res>("/api/library/import", {
            method: "POST",
            body,
          });
          res.importedCollection += batch.importedCollection;
          res.importedFavorites += batch.importedFavorites;
          res.omittedCollection += batch.omittedCollection;
          res.omittedFavorites += batch.omittedFavorites;
          start += size;
          completed++;
        }
        onNotice(
          `Importadas ${res.importedCollection} obras y ${res.importedFavorites} favoritos. Omitidas: ${res.omittedCollection} obras y ${res.omittedFavorites} favoritos.`,
        );
        sileo.success({ title: "Biblioteca importada" });
      } catch (error: unknown) {
        const msg =
          error instanceof Error
            ? error.message
            : "El archivo JSON no es válido.";
        onError(
          completed
            ? `Importación parcial. Se confirmaron ${completed} lotes. Puedes volver a importar el archivo. ${msg}`
            : msg,
        );
        sileo.error({ title: msg });
      } finally {
        setImporting(false);
        reload();
      }
    },
    [importing, onError, onNotice, reload],
  );

  return { importing, handleExport, handleImport };
}
