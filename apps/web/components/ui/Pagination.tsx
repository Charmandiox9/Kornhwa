import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "./Button";
export function Pagination({
  page,
  pages,
  onChange,
}: {
  page: number;
  pages: number;
  onChange: (page: number) => void;
}) {
  return (
    <nav
      aria-label="Paginación de biblioteca"
      className="mt-8 flex flex-wrap items-center justify-center gap-3 text-sm text-muted"
    >
      <Button
        variant="secondary"
        className="max-sm:px-2"
        disabled={page <= 1}
        onClick={() => onChange(Math.min(page - 1, pages))}
      >
        <ChevronLeft size={16} />
        Anterior
      </Button>
      <span aria-live="polite">
        {page} de {pages}
      </span>
      <Button
        variant="secondary"
        className="max-sm:px-2"
        disabled={page >= pages}
        onClick={() => onChange(page + 1)}
      >
        Siguiente
        <ChevronRight size={16} />
      </Button>
    </nav>
  );
}
