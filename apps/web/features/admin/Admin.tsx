"use client";
import { TABS } from "./presentation";
import { useAdmin } from "./useAdmin";
import { UsersPanel } from "./UsersPanel";
import { AssignmentsPanel } from "./AssignmentsPanel";
import { AuditPanel } from "./AuditPanel";
import { OverviewPanel } from "./OverviewPanel";
import { NotesPanel } from "./NotesPanel";

export default function Admin(props: Parameters<typeof useAdmin>[0]) {
  const model = useAdmin(props);
  const {
    isAdmin,
    activeTab,
    setActiveTab,
    tabRefs,
    notice,
    actionError,
    clearFeedback,
    handleTabKeyDown,
    user,
  } = model;
  if (!isAdmin) {
    return (
      <section className="admin" aria-labelledby="admin-restricted-title">
        <div className="admin-restricted">
          <span className="admin-eyebrow">ADMINISTRACIÓN</span>
          <h1 id="admin-restricted-title">Acceso restringido</h1>
          <p>
            {user
              ? "Esta sección solo está disponible para cuentas con rol de Administrador."
              : "Inicia sesión con una cuenta de administrador para acceder al panel."}
          </p>
          <a
            className="admin-btn-primary"
            href={user ? "/perfil" : "/ingresar"}
          >
            {user ? "Volver a mi perfil" : "Iniciar sesión"}
          </a>
        </div>
      </section>
    );
  }

  return (
    <section className="admin" aria-labelledby="admin-title">
      <header className="admin-header">
        <div className="admin-header-copy">
          <span className="admin-eyebrow">KORNHWA · ADMINISTRACIÓN</span>
          <h1 id="admin-title">Panel de administración</h1>
          <p className="admin-subtitle">
            Gestiona roles de acceso, asignaciones de obras y registro de
            auditoría.
          </p>
        </div>
        <a className="admin-btn-secondary" href="/perfil">
          Volver al perfil
        </a>
      </header>

      <div
        className="admin-tabs flex flex-wrap gap-2 min-w-0 max-[768px]:grid"
        role="tablist"
        aria-label="Secciones de administración"
      >
        {TABS.map((tab, index) => {
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              ref={(element) => {
                tabRefs.current[index] = element;
              }}
              type="button"
              role="tab"
              id={`admin-tab-${tab.id}`}
              aria-selected={selected}
              aria-controls={`admin-panel-${tab.id}`}
              tabIndex={selected ? 0 : -1}
              className="admin-tab"
              onClick={() => {
                clearFeedback();
                setActiveTab(tab.id);
              }}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {actionError && (
        <p className="admin-alert" role="alert">
          {actionError}
        </p>
      )}
      {notice && (
        <p className="admin-success" role="status">
          {notice}
        </p>
      )}

      {activeTab === "users" && <UsersPanel model={model} />}

      {activeTab === "assignments" && <AssignmentsPanel model={model} />}

      {activeTab === "audit" && <AuditPanel model={model} />}

      {activeTab === "overview" && <OverviewPanel />}

      {activeTab === "notes" && <NotesPanel />}
    </section>
  );
}
