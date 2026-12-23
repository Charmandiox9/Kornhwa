const ALLOWED_COVER_MIMES = ["image/webp", "image/png", "image/jpeg"] as const;

type AllowedCoverMime = (typeof ALLOWED_COVER_MIMES)[number];

const MIME_TO_EXT: Record<AllowedCoverMime, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

function isAllowedCoverMime(mime: string): mime is AllowedCoverMime {
  return (ALLOWED_COVER_MIMES as readonly string[]).includes(mime);
}

function normalizeCoverFile(file: File): File {
  const mime = file.type;
  if (!isAllowedCoverMime(mime)) return file;
  const trimmed = file.name.trim();
  const hasExtension = /\.[a-z0-9]{2,5}$/i.test(trimmed);
  if (trimmed && hasExtension) return file;
  const ext = MIME_TO_EXT[mime];
  return new File([file], `portada.${ext}`, { type: mime });
}

export function extractImageFromDataTransfer(
  data: DataTransfer | null,
): File | null {
  if (!data) return null;

  if (data.items) {
    for (let i = 0; i < data.items.length; i += 1) {
      const item = data.items[i];
      if (item.kind === "file" && isAllowedCoverMime(item.type)) {
        const file = item.getAsFile();
        if (file) return normalizeCoverFile(file);
      }
    }
  }

  if (data.files) {
    for (let i = 0; i < data.files.length; i += 1) {
      const file = data.files[i];
      if (isAllowedCoverMime(file.type)) {
        return normalizeCoverFile(file);
      }
    }
  }

  return null;
}

export async function readImageFromClipboard(): Promise<{
  file: File | null;
  error?: string;
}> {
  if (typeof navigator === "undefined" || !navigator.clipboard?.read) {
    return {
      file: null,
      error:
        "Tu navegador no permite leer el portapapeles desde el botón. Usa Ctrl+V sobre la tarjeta.",
    };
  }

  try {
    const items = await navigator.clipboard.read();
    for (const item of items) {
      for (const mime of ALLOWED_COVER_MIMES) {
        if (item.types.includes(mime)) {
          const blob = await item.getType(mime);
          const ext = MIME_TO_EXT[mime];
          return {
            file: new File([blob], `portada.${ext}`, { type: mime }),
          };
        }
      }
    }
    return {
      file: null,
      error: "No hay ninguna imagen JPG, PNG o WebP en el portapapeles.",
    };
  } catch (err) {
    const isNotAllowed =
      err instanceof DOMException && err.name === "NotAllowedError";
    return {
      file: null,
      error: isNotAllowed
        ? "Permiso denegado para leer el portapapeles. Usa Ctrl+V sobre la tarjeta."
        : "No se pudo leer el portapapeles. Usa Ctrl+V sobre la tarjeta.",
    };
  }
}
