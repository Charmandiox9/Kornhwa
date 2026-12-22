"use client";
import { useRef, useState } from "react";
import { media } from "@/features/catalog/covers";
import type { ReaderPage } from "@/features/catalog/types";
import type { ReadingDirection } from "./useReaderPrefs";

export function ReaderSeek({
  index,
  total,
  pages = [],
  hidden,
  direction,
  jump,
  reveal,
}: {
  index: number;
  total: number;
  pages?: ReaderPage[];
  hidden: boolean;
  direction: ReadingDirection;
  jump: (index: number) => void;
  reveal: () => void;
}) {
  const [preview, setPreview] = useState<number | null>(null);
  const dragging = useRef(false);
  const active = preview ?? index;
  const previewPage = preview !== null ? pages[preview] : null;
  const progressRatio = total > 1 ? active / (total - 1) : 0;
  const percent =
    direction === "rtl" ? (1 - progressRatio) * 100 : progressRatio * 100;
  return (
    <div
      className={
        "reader-seek" + (hidden && preview === null ? " is-hidden" : "")
      }
    >
      {previewPage && (
        <div
          className="reader-seek-preview"
          style={{ left: `clamp(52px, ${percent}%, calc(100% - 52px))` }}
          aria-hidden="true"
        >
          <img
            src={media(previewPage.id)}
            alt=""
            className="reader-seek-thumb"
          />
          <span>Pág. {active + 1}</span>
        </div>
      )}
      <span>
        Pág. {active + 1} / {total}
      </span>
      <input
        type="range"
        aria-label="Ir a página"
        aria-valuetext={"Página " + (active + 1) + " de " + total}
        dir={direction}
        min={1}
        max={total}
        value={active + 1}
        disabled={total === 1}
        onPointerDown={(e) => {
          dragging.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          setPreview(index);
          reveal();
        }}
        onPointerCancel={() => {
          dragging.current = false;
          setPreview(null);
        }}
        onPointerUp={(e) => {
          if (!dragging.current) return;
          dragging.current = false;
          const target = Number(e.currentTarget.value) - 1;
          setPreview(null);
          reveal();
          if (target !== index) jump(target);
        }}
        onChange={(e) => {
          reveal();
          const target = Number(e.target.value) - 1;
          if (dragging.current) setPreview(target);
          else jump(target);
        }}
      />
    </div>
  );
}
