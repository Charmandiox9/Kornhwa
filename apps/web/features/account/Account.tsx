"use client";

import { FormEvent, useEffect, useState } from "react";
import { sileo } from "sileo";

export type AccountUser = {
  id: string;
  email: string;
  name: string;
  roles: string[];
};

type Props = {
  section: string;
  user: AccountUser | null;
  refresh: () => Promise<void>;
};

type AuthResult = { message?: string; error?: { message?: string } };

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
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setProfileName(user?.name ?? "");
  }, [user?.name]);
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
        await auth("sign-up/email", {
          name: name.trim(),
          email: email.trim(),
          password,
          callbackURL: `${location.origin}/ingresar`,
        });
        setMessage(
          "Te enviamos un enlace de verificación. Confirma tu correo para activar la cuenta y luego inicia sesión.",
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
    const roleText = user.roles.length
      ? user.roles.map(formatRole).join(", ")
      : "Lector";
    return (
      <section
        className="mx-auto grid min-h-[62vh] w-[min(90%,1280px)] items-start justify-items-center py-[clamp(36px,8vh,84px)] max-[481px]:min-h-[55vh] max-[481px]:w-[min(92%,460px)] max-[481px]:py-8"
        aria-labelledby="account-title"
      >
        <div className="account-card">
          <span className="text-[12px] font-[750] tracking-[1.5px] text-[#c5a6ff]">
            TU CUENTA
          </span>
          <h1
            className="mt-[10px] mb-2 text-[clamp(28px,5vw,36px)] tracking-[-1.2px]"
            id="account-title"
          >
            Perfil
          </h1>
          <dl className="my-6 [&>div]:border-b [&>div]:border-[#34313b] [&>div]:py-[13px] [&_dt]:text-[13px] [&_dt]:text-[#bcb8c7] [&_dd]:mx-0 [&_dd]:mt-[5px] [&_dd]:wrap-anywhere">
            <div>
              <dt>Nombre</dt>
              <dd>{user.name}</dd>
            </div>
            <div>
              <dt>Correo electrónico</dt>
              <dd>{user.email}</dd>
            </div>
            <div>
              <dt>Roles</dt>
              <dd>{roleText}</dd>
            </div>
          </dl>
          <form className="grid gap-[17px]" onSubmit={saveProfile}>
            <label className="grid gap-[9px] text-[14px] font-semibold text-[#e9e6f0]">
              Editar nombre
              <input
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
            <button
              className="min-h-12 w-full rounded-[9px] bg-primary px-[18px] text-center font-bold text-white hover:bg-primary-hover disabled:cursor-wait disabled:opacity-60"
              type="submit"
              disabled={busy}
            >
              {busy ? "Guardando…" : "Guardar nombre"}
            </button>
          </form>
          <div className="mt-6">
            <button
              className="min-h-12 w-full rounded-[9px] bg-primary px-[18px] text-center font-bold text-white hover:bg-primary-hover disabled:cursor-wait disabled:opacity-60"
              type="button"
              disabled={busy}
              onClick={signOut}
            >
              {busy ? "Un momento…" : "Cerrar sesión"}
            </button>
          </div>
          <div className="mt-[22px] flex flex-wrap gap-x-5 gap-y-3 text-[14px] text-[#c5c1cf] [&_a]:font-[650] [&_a]:text-[#c5a6ff] [&_a:hover]:underline">
            <a href="/mi-biblioteca">Mis manhwas</a>
            <a href="/mi-biblioteca#historial">Historial de lectura</a>
            {isAdmin && <a href="/admin">Administración</a>}
          </div>
        </div>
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
            ? "Confirma tu correo para activar tu cuenta."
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
              <input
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
              <input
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
              <input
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
          <button
            className="min-h-12 w-full rounded-[9px] bg-primary px-[18px] text-center font-bold text-white hover:bg-primary-hover disabled:cursor-wait disabled:opacity-60"
            disabled={busy || (page === "restablecer" && !token)}
          >
            {busy ? "Un momento…" : title}
          </button>
        </form>
        {page === "ingresar" && (
          <div className="mt-[22px] flex flex-wrap gap-x-5 gap-y-3 text-[14px] text-[#c5c1cf] [&_a]:font-[650] [&_a]:text-[#c5a6ff] [&_a:hover]:underline">
            <a href="/recuperar">¿Olvidaste tu contraseña?</a>
            <a href="/registro">Crear una cuenta</a>
            <button
              className="text-left text-[14px] font-[650] text-[#c5a6ff] hover:not-disabled:underline disabled:cursor-not-allowed disabled:opacity-50"
              type="button"
              disabled={busy || !email.trim()}
              onClick={verifyEmail}
            >
              Reenviar verificación
            </button>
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
