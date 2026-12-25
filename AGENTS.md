# Kornhwa · Reglas de trabajo

## graphify
- **graphify** (`~/.Codex/skills/graphify/SKILL.md`) - any input to knowledge graph. Trigger: `/graphify`
When the user types `/graphify`, use the installed graphify skill or instructions before doing anything else.

## Skills recomendadas

Antes de implementar, leer únicamente las skills instaladas que apliquen a la tarea:

- **Simplicidad y código:** `ponytail` (solución mínima que resuelva el problema, sin sobre-ingeniería), `codebase-design` y `typescript-expert`.
- **Frontend, diseño, UI y UX:** `ui-ux-pro-max`, `impeccable`, `frontend-design`, `interface-design` (paneles, Estudio y Admin), `unslop-ui` / `redesign-existing-projects` (rediseños y pulido), `emil-design-eng` y `animate` (micro-interacciones y transiciones), `modern-web-guidance`, `tailwind-patterns`, `nextjs-best-practices`, `vercel-react-best-practices` y `web-design-guidelines`.
- **Backend, API y datos:** `nodejs-backend-patterns`, `api-patterns`, `database-design`, `docker-expert` y `security-audit`.
- **Depuración, pruebas y revisión:** `diagnosing-bugs` / `systematic-debugging`, `e2e-testing` / `webapp-testing`, `code-review` y `verification-before-completion`.

## Antes de empezar

- Leer [la definición del sistema](docs/SISTEMA.md), [el plan](docs/PLAN.md) y [la infraestructura](docs/INFRAESTRUCTURA.md). Responder en español. Usar inglés en identificadores de código y español en la interfaz.
- La fase inicial es de definición. Mientras se revisa la propuesta, trabajar solo en documentación y análisis. La indicación del responsable de continuar con la implementación abre la siguiente fase.
- Revisar el estado de Git y preservar trabajo ajeno. Los borradores iniciales no establecen la arquitectura. Evitar incluir dependencias instaladas, secretos, bases de datos, archivos subidos o contenido sin autorización en Git.

## Orquestación

1. El orquestador define el objetivo, contratos, archivos asignados, dependencias, casos de aceptación y exclusiones de cada tarea. Divide por responsabilidades sin escrituras simultáneas sobre el mismo archivo.
2. El asistente principal orquesta y audita. Para todas las tareas delegadas, incluidas las revisiones, repartir el trabajo exclusivamente entre GPT Luna 6.0 (`gpt-6-luna` con `reasoning_effort: "medium"`) y Gemini Helium mediante Antigravity CLI (`agy --model gemini-helium-medium --effort medium`). Si uno falla, comunicarlo y usar el otro con esfuerzo medio. Cualquier otro modelo o nivel de esfuerzo requiere autorización previa. Los subagentes no vuelven a delegar.
3. Cada agente reporta cambios, pruebas ejecutadas con resultados, pruebas pendientes, riesgos y cualquier desviación. Si hace falta cambiar un contrato compartido, coordinar con el orquestador antes de modificarlo.
4. El orquestador revisa diferencias y contratos, reproduce el flujo integrado, registra hallazgos y devuelve los fallos al responsable. Un informe favorable del agente por sí solo no cierra la tarea.
5. Registrar decisiones que alteren producto, costes, datos o permisos en la documentación. No desplegar, contratar servicios ni enviar contenido a terceros sin autorización.
6. Para Helium, compartir solo el contexto del proyecto necesario para la tarea. Excluir secretos, datos personales, archivos subidos y material privado de usuarios.

## Calidad al implementar

- TypeScript estricto, dependencias justificadas, migraciones versionadas y datos de prueba propios. Validar entradas, identidad, rol y pertenencia en el servidor.
- En cada cambio ejecutar las comprobaciones aplicables de formato, tipos, pruebas y compilación. Añadir regresiones para defectos corregidos. Informar de cualquier comprobación que falte.
- Ante cada cambio importante o funcionalidad agregada, crear el commit correspondiente en Git (mensajes claros y cambios agrupados por responsabilidad).
- Verificar interfaces con teclado y a 360, 768 y 1440 px. Cubrir carga, vacío, fallo y recuperación. No introducir controles decorativos que parezcan funcionales.
- Bloquear la entrega ante pérdida de datos, exposición de material privado, fallos de permisos o rotura del flujo principal. Documentar problemas menores con responsable y prioridad.
