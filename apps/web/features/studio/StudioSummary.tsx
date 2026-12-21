import { Activity, BookOpen, CheckCircle2, FileClock } from "lucide-react";
import { type PublisherModel } from "./useStudio";

export function StudioSummary({ model }: { model: PublisherModel }) {
  const { works, kpis } = model;
  return (
    <div className="pub-kpis" aria-label="Resumen editorial">
      <article className="pub-kpi-card">
        <div className="pub-kpi-top">
          <span>Obras publicadas</span>
          <BookOpen size={17} aria-hidden="true" />
        </div>
        <strong>{kpis.publishedWorks}</strong>
        <small>
          {works.length === 1
            ? "1 obra en catálogo"
            : `${works.length} obras en catálogo`}
        </small>
      </article>

      <article className="pub-kpi-card">
        <div className="pub-kpi-top">
          <span>Capítulos publicados</span>
          <CheckCircle2 size={17} aria-hidden="true" />
        </div>
        <strong>{kpis.publishedChapters}</strong>
        <small>Disponibles para lectura</small>
      </article>

      <article className="pub-kpi-card">
        <div className="pub-kpi-top">
          <span>Borrador / revisión</span>
          <FileClock size={17} aria-hidden="true" />
        </div>
        <strong>{kpis.draftReviewChapters}</strong>
        <small>En edición o por publicar</small>
      </article>

      <article
        className={`pub-kpi-card${
          kpis.jobsInQueueOrError > 0 ? " is-attention" : ""
        }`}
      >
        <div className="pub-kpi-top">
          <span>Trabajos en cola / error</span>
          <Activity size={17} aria-hidden="true" />
        </div>
        <strong>{kpis.jobsInQueueOrError}</strong>
        <small>
          {kpis.jobsInQueueOrError > 0
            ? "Requiere seguimiento o reintento"
            : "Cola sin incidencias"}
        </small>
      </article>
    </div>
  );
}
