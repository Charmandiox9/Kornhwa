"use client";
import { useState } from "react";
import { ReaderPage } from "@/features/catalog/types";
import { media } from "@/features/catalog/covers";

export function Panel({ page, index }: { page: ReaderPage; index: number }) {
  const [error, setError] = useState(false);
  return error ? (
    <button
      type="button"
      className="secondary lib-reader-page-retry"
      onClick={() => setError(false)}
    >
      Reintentar página {index + 1}
    </button>
  ) : (
    <img
      loading={index ? "lazy" : "eager"}
      src={media(page.id)}
      alt={"Página " + (index + 1)}
      width={page.width}
      height={page.height}
      style={{ height: "auto" }}
      onError={() => setError(true)}
    />
  );
}
