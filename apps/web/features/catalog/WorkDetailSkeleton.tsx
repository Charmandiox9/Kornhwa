export function WorkDetailSkeleton() {
  return (
    <section
      className="work-intro"
      role="status"
      aria-busy="true"
      aria-live="polite"
    >
      <span className="sr-only">Cargando detalles de la obra...</span>
      <div
        className="work-panorama bg-white/5 motion-safe:animate-pulse"
        aria-hidden="true"
      />
      <div className="work-layout" aria-hidden="true">
        <div className="work-portrait bg-white/10 motion-safe:animate-pulse" />
        <div className="lib-detail-body w-full min-w-0">
          <div className="lib-badges flex flex-wrap gap-2 mb-1.5">
            <span className="lib-badge h-5 w-16 bg-white/10 motion-safe:animate-pulse" />
            <span className="lib-badge h-5 w-20 bg-white/10 motion-safe:animate-pulse" />
            <span className="lib-badge h-5 w-24 bg-white/10 motion-safe:animate-pulse" />
          </div>
          <div className="my-1 h-8 w-full max-w-md rounded-md bg-white/15 sm:h-9 motion-safe:animate-pulse" />
          <div className="work-metrics flex flex-wrap gap-x-4 gap-y-2 mt-2">
            <span className="h-4 w-24 rounded bg-white/10 motion-safe:animate-pulse" />
            <span className="h-4 w-28 rounded bg-white/10 motion-safe:animate-pulse" />
            <span className="h-4 w-20 rounded bg-white/10 motion-safe:animate-pulse" />
          </div>
          <div className="lib-aliases mt-2 h-3.5 w-44 max-w-full rounded bg-white/10 motion-safe:animate-pulse" />
        </div>
      </div>
    </section>
  );
}
