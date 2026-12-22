"use client";
import { useState } from "react";
import { ReaderPage } from "@/features/catalog/types";
import { media } from "@/features/catalog/covers";

export function Panel({
  page,
  index,
  eager = false,
}: {
  page: ReaderPage;
  index: number;
  eager?: boolean;
}) {
  const [error, setError] = useState(false);
  const src = media(page.id);
  return (
    <div
      className="reader-image"
      style={
        error ? { aspectRatio: `${page.width} / ${page.height}` } : undefined
      }
    >
      {error ? (
        <button
          type="button"
          className="secondary lib-reader-page-retry"
          onClick={() => setError(false)}
        >
          Reintentar página {index + 1}
        </button>
      ) : (
        <img
          draggable={false}
          decoding="async"
          loading={eager || index === 0 ? "eager" : "lazy"}
          src={src}
          alt={`Página ${index + 1}`}
          width={page.width}
          height={page.height}
          style={{ height: "auto" }}
          onError={() => setError(true)}
        />
      )}
    </div>
  );
}
