"use client";

import { FormEvent, useEffect, useState } from "react";
import {
  ChevronRight,
  History,
  LibraryBig,
  LogOut,
  PenLine,
  Shield,
} from "lucide-react";
import { sileo } from "sileo";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";

export type AccountUser = {
  id: string;
  email: string;
  name: string;
  roles: string[];
  showAdultContent?: boolean;
};

type Props = {
  section: string;
  user: AccountUser | null;
  refresh: () => Promise<void>;
};

type AuthResult = {
  message?: string;
  token?: string | null;
  error?: { message?: string };
};

const roleLabels: Record<string, string> = {
  READER: "Lector",
  PUBLISHER: "Publicador",
  ADMIN: "Administrador",
};

function formatRole(role: string): string {
  return roleLabels[role] ?? role;
}

async function auth(
  path: string,
  body: Record<string, string>,
): Promise<AuthResult> {
  const response = await fetch(`/api/auth/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify(body),
  });
  let result: AuthResult = {};
  try {
    result = (await response.json()) as AuthResult;
  } catch {
    // The API can return an empty response after a successful action.
  }
  if (!response.ok || result.error) {
    throw new Error(
      result.error?.message ||
        result.message ||
        "No se pudo completar la solicitud. Inténtalo de nuevo.",
    );
  }
  return result;
}

export default function Account({ section, user, refresh }: Props) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [token, setToken] = useState("");
  const [profileName, setProfileName] = useState(user?.name ?? "");
  const [showAdultContent, setShowAdultContent] = useState(
    Boolean(user?.showAdultContent),
  );
  const [savingAdult, setSavingAdult] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [requireEmailVerification, setRequireEmailVerification] = useState<
    boolean | null
  >(null);
  useEffect(() => {
    setProfileName(user?.name ?? "");
  }, [user?.name]);
  useEffect(() => {
    setShowAdultContent(Boolean(user?.showAdultContent));
  }, [user?.showAdultContent]);
  useEffect(() => {
    if (section === "restablecer") {
      const value = new URLSearchParams(window.location.search).get("token");
      if (value) {
        setToken(value);
        history.replaceState(null, "", "/restablecer");
      }
    }
  }, []);

  const page = section.replace(/^#?\/?/, "").split("/")[0];
  useEffect(() => {
    if (page !== "registro") return;
    let active = true;
    fetch("/api/account/config", { credentials: "same-origin" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { requireEmailVerification?: unknown } | null) => {
        if (active && typeof data?.requireEmailVerification === "boolean") {
          setRequireEmailVerification(data.requireEmailVerification);
        }
      })
      .catch(() => {
        // Fallback neutral si la API no responde el flag de configuración.
      });
    return () => {
      active = false;
    };
  }, [page]);
  const title =
    page === "registro"
      ? "Crear cuenta"
      : page === "recuperar"
        ? "Recuperar contraseña"
        : page === "restablecer"
          ? "Elegir contraseña nueva"
          : "Iniciar sesión";
  function clearNotice() {
    setError("");
    setMessage("");
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    clearNotice();
    setBusy(true);
    try {
      if (page === "registro") {
        const result = await auth("sign-up/email", {
          name: name.trim(),
          email: email.trim(),
          password,
          callbackURL: `${location.origin}/ingresar`,
        });
        const needsVerification =
          requireEmailVerification === true && !result.token;
        setMessage(
          needsVerification
            ? "Te enviamos un enlace de verificación. Confirma tu correo para activar la cuenta y luego inicia sesión."
            : "Cuenta creada. Ya puedes iniciar sesión.",
        );
        setPassword("");
      } else if (page === "recuperar") {
        await auth("request-password-reset", {
          email: email.trim(),
          redirectTo: `${location.origin}/restablecer`,
        });
        setMessage(
          "Si existe una cuenta con ese correo, recibirás un enlace para cambiar la contraseña.",
        );
      } else if (page === "restablecer") {
        await auth("reset-password", { token, newPassword: password });
        setMessage("Contraseña actualizada. Ya puedes iniciar sesión.");
        setPassword("");
      } else {
        await auth("sign-in/email", { email: email.trim(), password });
        await refresh();
        location.assign("/perfil");
      }
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Ocurrió un error. Inténtalo de nuevo.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function signOut() {
    clearNotice();
    setBusy(true);
    try {
      await auth("sign-out", {});
      await refresh();
      location.assign("/ingresar");
    } catch (caught) {
      const msg =
        caught instanceof Error
          ? caught.message
          : "No se pudo cerrar la sesión.";
      setError(msg);
      sileo.error({ title: msg });
    } finally {
      setBusy(false);
    }
  }
  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    clearNotice();
    const trimmed = profileName.trim();
    if (!trimmed || trimmed.length > 80) {
      setError("El nombre debe tener entre 1 y 80 caracteres.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/me", {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          "X-Kornhwa": "account",
        },
        credentials: "same-origin",
        body: JSON.stringify({ name: trimmed }),
      });
      const result = (await response.json().catch(() => ({}))) as {
        message?: string;
      };
      if (!response.ok) {
        throw new Error(result.message || "No se pudo actualizar el nombre.");
      }
      await refresh();
      setMessage("Nombre actualizado.");
      sileo.success({ title: "Nombre actualizado" });
    } catch (caught) {
      const msg =
        caught instanceof Error
          ? caught.message
          : "No se pudo actualizar el nombre.";
      setError(msg);
      sileo.error({ title: msg });
    } finally {
      setBusy(false);
    }
  }
  async function toggleAdultContent(nextValue: boolean) {
    const previousValue = showAdultContent;
    setShowAdultContent(nextValue);
    setSavingAdult(true);
    try {
      const response = await fetch("/api/me", {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          "X-Kornhwa": "account",
        },
        credentials: "same-origin",
        body: JSON.stringify({ showAdultContent: nextValue }),
      });
      const result = (await response.json().catch(() => ({}))) as {
        message?: string;
      };
      if (!response.ok) {
        throw new Error(
          result.message ||
            "No se pudo actualizar la preferencia de contenido.",
        );
      }
      await refresh();
      sileo.success({
        title: nextValue ? "Contenido +18 activado" : "Contenido +18 oculto",
      });
    } catch (caught) {
      setShowAdultContent(previousValue);
      const msg =
        caught instanceof Error
          ? caught.message
          : "No se pudo actualizar la preferencia de contenido.";
      sileo.error({ title: msg });
    } finally {
      setSavingAdult(false);
    }
  }
  async function verifyEmail() {
    clearNotice();
    setBusy(true);
    try {
      await auth("send-verification-email", {
        email: user?.email || email.trim(),
        callbackURL: `${location.origin}/#ingresar`,
      });
      setMessage("Te enviamos un nuevo enlace de verificación.");
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "No se pudo enviar el enlace.",
      );
    } finally {
      setBusy(false);
    }
  }

  if (page === "perfil" && user) {
    const isAdmin = user.roles.includes("ADMIN");
    const isPublisher = isAdmin || user.roles.includes("PUBLISHER");
    const displayRoles = user.roles.length
      ? user.roles.map(formatRole)
      : ["Lector"];
    const initial = (user.name || user.email || "U")
      .trim()
      .charAt(0)
      .toUpperCase();
    return (
      <section
        className="mx-auto grid min-h-[60vh] w-full max-w-[960px] content-start gap-5 py-10 max-[641px]:py-6"
        aria-labelledby="account-title"
      >
        <header className="flex flex-wrap items-center justify-between gap-4 rounded-[20px] border border-white/10 bg-[#171620] p-6 shadow-[0_14px_40px_#0005] max-[641px]:p-5">
          <div className="flex min-w-0 items-center gap-4">
            <span
              className="flex size-16 flex-none items-center justify-center rounded-full border border-[#6c50a3] bg-[#2a2140] font-display text-[26px] font-extrabold text-accent"
              aria-hidden="true"
            >
              {initial}
            </span>
            <div className="min-w-0 grid gap-1">
              <span className="text-[11px] font-[750] tracking-[0.14em] text-[#c5a6ff]">
                TU CUENTA
              </span>
              <h1
                className="m-0 truncate font-display text-[clamp(24px,4vw,32px)] font-extrabold tracking-[-0.04em] text-[#f6f5fa]"
                id="account-title"
              >
                {user.name}
              </h1>
              <span className="truncate text-[14px] text-[#b4aec4]">
                {user.email}
              </span>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {displayRoles.map((role) => (
                  <span
                    key={role}
                    className="rounded-full border border-[#57417f] bg-[#241c38] px-2.5 py-0.5 text-[11px] font-semibold text-[#dfd2ff]"
                  >
                    {role}
                  </span>
                ))}
              </div>
            </div>
          </div>
          <Button
            variant="danger"
            className="min-h-11 border-[#7b3e50]/70 px-4 text-[#f5c2cf] hover:border-[#b05670] hover:text-[#ffdce4] max-[641px]:w-full"
            type="button"
            disabled={busy}
            onClick={signOut}
          >
            <LogOut size={16} aria-hidden="true" />
            {busy ? "Un momento…" : "Cerrar sesión"}
          </Button>
        </header>

        <div className="grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] gap-5 max-[768px]:grid-cols-1">
          <div className="rounded-[20px] border border-white/10 bg-[#171620] p-6 max-[641px]:p-5">
            <h2 className="m-0 font-display text-[19px] font-extrabold text-[#f6f5fa]">
              Datos de la cuenta
            </h2>
            <p className="mt-1 mb-5 max-w-none text-[13px] text-[#9e99b0]">
              Actualiza el nombre que se muestra en tu perfil y en el Estudio.
            </p>
            <form className="grid gap-4" onSubmit={saveProfile}>
              <label className="grid gap-2 text-[14px] font-semibold text-[#e9e6f0]">
                Editar nombre
                <Input
                  className="account-input"
                  autoComplete="name"
                  name="name"
                  required
                  minLength={1}
                  maxLength={80}
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                />
              </label>
              {error && (
                <p
                  className="m-0 rounded-lg border border-[#7b3e50] bg-[#3a1f29] px-3 py-[11px] text-[14px] text-[#ffdce4]"
                  role="alert"
                >
                  {error}
                </p>
              )}
              {message && (
                <p
                  className="m-0 rounded-lg border border-[#3d6c58] bg-[#1b3027] px-3 py-[11px] text-[14px] text-[#d7ffea]"
                  role="status"
                >
                  {message}
                </p>
              )}
              <Button
                className="primary min-h-11 justify-self-start px-6 max-[641px]:w-full"
                type="submit"
                disabled={busy}
              >
                {busy ? "Guardando…" : "Guardar nombre"}
              </Button>
            </form>
          </div>

          <nav
            aria-label="Accesos rápidos de cuenta"
            className="grid content-start gap-3 rounded-[20px] border border-white/10 bg-[#171620] p-6 max-[641px]:p-5"
          >
            <h2 className="m-0 font-display text-[19px] font-extrabold text-[#f6f5fa]">
              Accesos rápidos
            </h2>
            <p className="mt-1 mb-1 max-w-none text-[13px] text-[#9e99b0]">
              Accede a tu biblioteca, historial y herramientas según tu rol.
            </p>
            <a
              href="/mi-biblioteca"
              className="flex items-center justify-between gap-3 rounded-[13px] border border-white/10 bg-[#12111a] p-3.5 transition-colors hover:border-accent"
            >
              <span className="flex min-w-0 items-center gap-3">
                <span className="flex size-9 flex-none items-center justify-center rounded-[10px] border border-[#57417f] bg-[#241c38] text-accent">
                  <LibraryBig size={17} aria-hidden="true" />
                </span>
                <span className="grid min-w-0">
                  <strong className="text-[14px] font-bold text-[#f4f1fc]">
                    Mis manhwas
                  </strong>
                  <span className="truncate text-[12px] text-[#9e99b0]">
                    Tu lista y progreso guardado
                  </span>
                </span>
              </span>
              <ChevronRight size={17} className="flex-none text-[#9e99b0]" />
            </a>
            <a
              href="/mi-biblioteca#historial"
              className="flex items-center justify-between gap-3 rounded-[13px] border border-white/10 bg-[#12111a] p-3.5 transition-colors hover:border-accent"
            >
              <span className="flex min-w-0 items-center gap-3">
                <span className="flex size-9 flex-none items-center justify-center rounded-[10px] border border-[#57417f] bg-[#241c38] text-accent">
                  <History size={17} aria-hidden="true" />
                </span>
                <span className="grid min-w-0">
                  <strong className="text-[14px] font-bold text-[#f4f1fc]">
                    Historial de lectura
                  </strong>
                  <span className="truncate text-[12px] text-[#9e99b0]">
                    Capítulos leídos recientemente
                  </span>
                </span>
              </span>
              <ChevronRight size={17} className="flex-none text-[#9e99b0]" />
            </a>
            {isPublisher && (
              <a
                href="/estudio"
                className="flex items-center justify-between gap-3 rounded-[13px] border border-white/10 bg-[#12111a] p-3.5 transition-colors hover:border-accent"
              >
                <span className="flex min-w-0 items-center gap-3">
                  <span className="flex size-9 flex-none items-center justify-center rounded-[10px] border border-[#57417f] bg-[#241c38] text-accent">
                    <PenLine size={17} aria-hidden="true" />
                  </span>
                  <span className="grid min-w-0">
                    <strong className="text-[14px] font-bold text-[#f4f1fc]">
                      Estudio editorial
                    </strong>
                    <span className="truncate text-[12px] text-[#9e99b0]">
                      Obras, capítulos e importaciones
                    </span>
                  </span>
                </span>
                <ChevronRight size={17} className="flex-none text-[#9e99b0]" />
              </a>
            )}
            {isAdmin && (
              <a
                href="/admin"
                className="flex items-center justify-between gap-3 rounded-[13px] border border-white/10 bg-[#12111a] p-3.5 transition-colors hover:border-accent"
              >
                <span className="flex min-w-0 items-center gap-3">
                  <span className="flex size-9 flex-none items-center justify-center rounded-[10px] border border-[#57417f] bg-[#241c38] text-accent">
                    <Shield size={17} aria-hidden="true" />
                  </span>
                  <span className="grid min-w-0">
                    <strong className="text-[14px] font-bold text-[#f4f1fc]">
                      Administración
                    </strong>
                    <span className="truncate text-[12px] text-[#9e99b0]">
                      Roles, auditoría, métricas y cola
                    </span>
                  </span>
                </span>
                <ChevronRight size={17} className="flex-none text-[#9e99b0]" />
              </a>
            )}
          </nav>
        </div>

        <section
          aria-labelledby="content-preferences-title"
          className="rounded-[20px] border border-white/10 bg-[#171620] p-6 max-[641px]:p-5"
        >
          <h2
            id="content-preferences-title"
            className="m-0 font-display text-[19px] font-extrabold text-[#f6f5fa]"
          >
            Preferencias de contenido
          </h2>
          <label className="mt-4 flex min-h-11 cursor-pointer items-start gap-3.5 rounded-[13px] border border-white/10 bg-[#12111a] p-4 transition-colors hover:border-accent has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent has-[:disabled]:cursor-wait has-[:disabled]:opacity-70">
            <input
              type="checkbox"
              className="mt-0.5 size-5 flex-none cursor-pointer accent-violet-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-wait"
              checked={showAdultContent}
              disabled={savingAdult}
              onChange={(e) => void toggleAdultContent(e.target.checked)}
            />
            <span className="grid gap-1">
              <strong className="text-[14px] font-bold text-[#f4f1fc]">
                Mostrar contenido para adultos (+18)
              </strong>
              <span className="text-[13px] leading-relaxed text-[#9e99b0]">
                Por defecto la página principal y el catálogo muestran solo
                obras aptas para todo público. Marca esta casilla si confirmas
                ser mayor de 18 años y deseas que las obras clasificadas como
                Adulto +18 también aparezcan en el inicio, últimos capítulos,
                tendencias y recomendaciones.
              </span>
              {savingAdult && (
                <span className="text-[12px] font-semibold text-[#c5a6ff]">
                  Guardando preferencia…
                </span>
              )}
            </span>
          </label>
        </section>
      </section>
    );
  }
  if (page === "perfil")
    return (
      <section className="mx-auto grid min-h-[62vh] w-[min(90%,1280px)] items-start justify-items-center py-[clamp(36px,8vh,84px)] max-[481px]:min-h-[55vh] max-[481px]:w-[min(92%,460px)] max-[481px]:py-8">
        <div className="account-card">
          <h1
            className="mt-[10px] mb-2 text-[clamp(28px,5vw,36px)] tracking-[-1.2px]"
            id="account-title"
          >
            Inicia sesión para ver tu perfil
          </h1>
          <a
            className="mt-5 flex min-h-12 w-full items-center justify-center rounded-[9px] bg-primary px-[18px] text-center font-bold text-white hover:bg-primary-hover disabled:cursor-wait disabled:opacity-60"
            href="/ingresar"
          >
            Ir a iniciar sesión
          </a>
        </div>
      </section>
    );

  return (
    <section
      className="mx-auto grid min-h-[62vh] w-[min(90%,1280px)] items-start justify-items-center py-[clamp(36px,8vh,84px)] max-[481px]:min-h-[55vh] max-[481px]:w-[min(92%,460px)] max-[481px]:py-8"
      aria-labelledby="account-title"
    >
      <div className="account-card">
        <span className="text-[12px] font-[750] tracking-[1.5px] text-[#c5a6ff]">
          KORNHWA · CUENTA
        </span>
        <h1
          className="mt-[10px] mb-2 text-[clamp(28px,5vw,36px)] tracking-[-1.2px]"
          id="account-title"
        >
          {title}
        </h1>
        <p className="mt-0 mb-6 text-[14px] text-[#c4c1ce]">
          {page === "registro"
            ? requireEmailVerification
              ? "Confirma tu correo para activar tu cuenta."
              : "Crea tu cuenta de Kornhwa."
            : page === "recuperar"
              ? "Te enviaremos un enlace seguro a tu correo."
              : page === "restablecer"
                ? "Usa una contraseña nueva para proteger tu cuenta."
                : "Accede a tu perfil de Kornhwa."}
        </p>
        <form className="grid gap-[17px]" onSubmit={submit}>
          {page === "registro" && (
            <label className="grid gap-[9px] text-[14px] font-semibold text-[#e9e6f0]">
              Nombre
              <Input
                className="account-input"
                autoComplete="name"
                name="name"
                required
                maxLength={100}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
          )}
          {page !== "restablecer" && (
            <label className="grid gap-[9px] text-[14px] font-semibold text-[#e9e6f0]">
              Correo electrónico
              <Input
                className="account-input"
                autoComplete="email"
                name="email"
                type="email"
                required
                maxLength={254}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
          )}
          {page !== "recuperar" && (
            <label className="grid gap-[9px] text-[14px] font-semibold text-[#e9e6f0]">
              {page === "restablecer" ? "Nueva contraseña" : "Contraseña"}
              <Input
                className="account-input"
                autoComplete={
                  page === "ingresar" ? "current-password" : "new-password"
                }
                name="password"
                type="password"
                required
                minLength={8}
                maxLength={128}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
          )}
          {page === "restablecer" && !token && (
            <p
              className="m-0 rounded-lg border border-[#7b3e50] bg-[#3a1f29] px-3 py-[11px] text-[14px] text-[#ffdce4]"
              role="alert"
            >
              El enlace no incluye un token válido. Solicita otro enlace de
              recuperación.
            </p>
          )}
          {error && (
            <p
              className="m-0 rounded-lg border border-[#7b3e50] bg-[#3a1f29] px-3 py-[11px] text-[14px] text-[#ffdce4]"
              role="alert"
            >
              {error}
            </p>
          )}
          {message && (
            <p
              className="m-0 rounded-lg border border-[#3d6c58] bg-[#1b3027] px-3 py-[11px] text-[14px] text-[#d7ffea]"
              role="status"
            >
              {message}
            </p>
          )}
          <Button
            type="submit"
            className="min-h-12 w-full rounded-[9px] bg-primary px-[18px] text-center font-bold text-white hover:bg-primary-hover disabled:cursor-wait disabled:opacity-60"
            disabled={busy || (page === "restablecer" && !token)}
          >
            {busy ? "Un momento…" : title}
          </Button>
        </form>
        {page === "ingresar" && (
          <div className="mt-[22px] flex flex-wrap gap-x-5 gap-y-3 text-[14px] text-[#c5c1cf] [&_a]:font-[650] [&_a]:text-[#c5a6ff] [&_a:hover]:underline">
            <a href="/recuperar">¿Olvidaste tu contraseña?</a>
            <a href="/registro">Crear una cuenta</a>
            <Button
              variant="ghost"
              className="px-0 text-left text-[14px] font-[650] text-[#c5a6ff] hover:not-disabled:underline disabled:cursor-not-allowed disabled:opacity-50"
              type="button"
              disabled={busy || !email.trim()}
              onClick={verifyEmail}
            >
              Reenviar verificación
            </Button>
          </div>
        )}
        {page === "registro" && (
          <div className="mt-[22px] flex flex-wrap gap-x-5 gap-y-3 text-[14px] text-[#c5c1cf] [&_a]:font-[650] [&_a]:text-[#c5a6ff] [&_a:hover]:underline">
            <span>¿Ya tienes cuenta?</span>
            <a href="/ingresar">Iniciar sesión</a>
          </div>
        )}
        {(page === "recuperar" || page === "restablecer") && (
          <div className="mt-[22px] flex flex-wrap gap-x-5 gap-y-3 text-[14px] text-[#c5c1cf] [&_a]:font-[650] [&_a]:text-[#c5a6ff] [&_a:hover]:underline">
            <a href="/ingresar">Volver a iniciar sesión</a>
          </div>
        )}
      </div>
    </section>
  );
}
