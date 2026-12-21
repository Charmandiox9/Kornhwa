import type { Metadata } from "next";
import { ArrowLeft, Compass, House } from "lucide-react";
import { Brand } from "@/components/Brand";

export const metadata: Metadata = {
  title: "Página no encontrada",
  robots: { index: false, follow: false },
};

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="site-header">
        <div className="wrap bar">
          <Brand href="/" />
          <a href="/biblioteca" className="secondary ml-auto min-h-10 px-4">
            <Compass size={16} />
            Biblioteca
          </a>
        </div>
      </header>
      <main className="wrap grid flex-1 place-items-center py-14">
        <section className="grid w-[min(100%,520px)] justify-items-center gap-4 rounded-[22px] border border-white/10 bg-[#171620] px-8 py-12 text-center shadow-[0_20px_60px_#0007]">
          <span className="rounded-full border border-[#57417f] bg-[#2a2140] px-3.5 py-1 text-[12px] font-[750] tracking-[0.14em] text-[#d7bdff]">
            ERROR 404
          </span>
          <h1 className="m-0 font-display text-[clamp(56px,10vw,88px)] font-extrabold leading-none tracking-[-0.06em] text-accent">
            404
          </h1>
          <h2 className="m-0 font-display text-[22px] font-bold text-[#f6f5fa]">
            No encontramos esta página
          </h2>
          <p className="m-0 max-w-[380px] text-[14px] leading-[1.6] text-[#b8b3c7]">
            El enlace puede haber cambiado, la obra fue retirada o la dirección
            no existe en Kornhwa.
          </p>
          <div className="mt-2 flex flex-wrap items-center justify-center gap-3">
            <a className="primary" href="/">
              <House size={17} />
              Ir al inicio
            </a>
            <a className="secondary" href="/biblioteca">
              <ArrowLeft size={17} />
              Explorar biblioteca
            </a>
          </div>
        </section>
      </main>
      <footer className="wrap">
        Kornhwa · Manga, manhwa y cómic en español
      </footer>
    </div>
  );
}
