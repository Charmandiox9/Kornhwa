"use client";

export function CardSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div
      className="catalog-grid grid grid-cols-6 gap-x-[18px] gap-y-[26px] max-[1121px]:grid-cols-4 max-[911px]:gap-x-3 max-[911px]:gap-y-5 max-[641px]:grid-cols-2"
      aria-busy="true"
      aria-label="Cargando publicaciones"
    >
      {Array.from({ length: count }).map((_, index) => (
        <div key={index} className="min-w-0 motion-safe:animate-pulse">
          <div className="aspect-[0.72] w-full rounded-[13px] bg-[#1e1d26]" />
          <div className="mt-3 h-4 w-4/5 rounded bg-[#23212c]" />
          <div className="mt-2 h-3 w-1/2 rounded bg-[#1d1c25]" />
          <div className="my-4 h-3 w-2/3 rounded bg-surface" />
        </div>
      ))}
    </div>
  );
}
