"use client";

export interface ReaderTopProgressProps {
  index: number;
  total: number;
  hidden?: boolean;
  onJump: (pageIndex: number) => void;
}

const MAX_SEGMENTS = 80;

export function ReaderTopProgress({
  index,
  total,
  hidden = false,
  onJump,
}: ReaderTopProgressProps) {
  if (total <= 0) return null;

  const clampedIndex = Math.max(0, Math.min(index, total - 1));
  const segmentCount = Math.min(total, MAX_SEGMENTS);
  const activeSegment = Math.min(
    segmentCount - 1,
    Math.floor((clampedIndex * segmentCount) / total),
  );

  return (
    <nav
      aria-label="Progreso de páginas"
      className={
        "fixed top-0 inset-x-0 z-30 hidden sm:flex h-1.5 gap-px hover:h-2.5 transition-[height,opacity] duration-200 motion-reduce:transition-none " +
        (hidden
          ? "pointer-events-none opacity-0 has-[:focus-visible]:pointer-events-auto has-[:focus-visible]:opacity-100"
          : "opacity-100")
      }
    >
      {Array.from({ length: segmentCount }, (_, segmentIndex) => {
        const targetPage =
          segmentCount === total
            ? segmentIndex
            : segmentIndex === segmentCount - 1
              ? total - 1
              : Math.ceil((segmentIndex * total) / segmentCount);
        const pageNum = targetPage + 1;
        const isCurrent = segmentIndex === activeSegment;
        const isPassed = segmentIndex < activeSegment;

        const segmentClass = isCurrent
          ? "bg-[#b497ff]"
          : isPassed
            ? "bg-[#7946e8]/55 hover:bg-[#7946e8]/85"
            : "bg-white/15 hover:bg-white/35";

        return (
          <button
            key={segmentIndex}
            type="button"
            aria-label={`Ir a página ${pageNum}`}
            aria-current={isCurrent ? "step" : undefined}
            title={`Página ${pageNum} de ${total}`}
            onClick={() => onJump(targetPage)}
            className={
              "h-full min-w-0 flex-1 transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b497ff] focus-visible:ring-inset " +
              segmentClass
            }
          />
        );
      })}
    </nav>
  );
}
