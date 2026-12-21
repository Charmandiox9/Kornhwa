import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Upload, X } from "lucide-react";
export default function Studio() {
  const [pages, setPages] = useState([
      "/media/demo/5.webp",
      "/media/demo/chapter.webp",
    ]),
    [preview, setPreview] = useState(false),
    [error, setError] = useState("");
  const urls = useRef<string[]>([]),
    drag = useRef(-1);
  useEffect(
    () => () => urls.current.forEach((url) => URL.revokeObjectURL(url)),
    [],
  );
  function move(from: number, to: number) {
    if (from < 0 || to < 0 || to >= pages.length) return;
    const next = [...pages];
    next.splice(to, 0, ...next.splice(from, 1));
    setPages(next);
    drag.current = -1;
  }
  return (
    <section className="studio">
      <small>ESTUDIO · BORRADOR LOCAL</small>
      <h1>Ordenar páginas</h1>
      <p>Heredero del Eclipse · Capítulo 106</p>
      <div className="actions">
        <label className="primary">
          <Upload /> Añadir imágenes
          <input
            className="file"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            onChange={(e) => {
              const files = Array.from(e.target.files || []).sort((a, b) =>
                a.name.localeCompare(b.name, "es", { numeric: true }),
              );
              e.target.value = "";
              if (
                pages.length + files.length > 200 ||
                files.some(
                  (f) =>
                    !["image/jpeg", "image/png", "image/webp"].includes(
                      f.type,
                    ) || f.size > 15 * 1024 * 1024,
                )
              ) {
                setError(
                  "Máximo 200 páginas y 15 MB por imagen JPG, PNG o WebP.",
                );
                return;
              }
              const added = files.map((f) => URL.createObjectURL(f));
              urls.current.push(...added);
              setPages([...pages, ...added]);
              setError("");
            }}
          />
        </label>
        <button
          className="secondary"
          disabled={!pages.length}
          onClick={() => setPreview(!preview)}
        >
          {preview ? "Editar orden" : "Previsualizar"}
        </button>
      </div>
      <p role="status">
        {error || "Los cambios se descartan al salir de este prototipo."}
      </p>
      {preview ? (
        <div className="reader">
          {pages.map((src, i) => (
            <img key={src} src={src} alt={"Página " + (i + 1)} />
          ))}
        </div>
      ) : (
        <div className="grid">
          {pages.map((src, i) => (
            <article
              key={src}
              draggable
              onDragStart={() => (drag.current = i)}
              onDragEnd={() => (drag.current = -1)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => move(drag.current, i)}
            >
              <img
                className="cover"
                draggable={false}
                src={src}
                alt={"Página " + (i + 1)}
              />
              <div className="row">
                {i + 1}
                <button
                  disabled={!i}
                  aria-label={"Retroceder página " + (i + 1)}
                  onClick={() => move(i, i - 1)}
                >
                  <ChevronLeft />
                </button>
                <button
                  disabled={i === pages.length - 1}
                  aria-label={"Avanzar página " + (i + 1)}
                  onClick={() => move(i, i + 1)}
                >
                  <ChevronRight />
                </button>
                <button
                  aria-label={"Quitar página " + (i + 1)}
                  onClick={() => setPages(pages.filter((p) => p !== src))}
                >
                  <X />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
