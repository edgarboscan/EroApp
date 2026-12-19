# Regla de Mantenimiento Obligatorio del Centro de Ayuda, Diagramas y Documentación

## Regla Mandataria de Actualización Continua

A partir de esta fecha, **cualquier cambio, nueva funcionalidad, ajuste de flujo, nueva regla de negocio, nuevo estado o modificación en la base de datos en cualquier módulo de AUREO ERP / ERO ERP DEBE actualizarse inmediatamente en:**
1. **El Centro de Ayuda** (`packages/shared/src/data/userManualData.ts` -> recompilar `@ero/shared`).
2. **Los Diagramas de Flujo de Datos (DFD)** en `docs/dfd/`.
3. **Los Diagramas Entidad-Relación (DER / ERD)** en `docs/erd/` (si se modifica el esquema de base de datos).

### Ámbito y Cobertura Obligatoria
Siempre que se modifique o extienda:
1. **Un Módulo o Proceso del ERP** (Ventas, POS, Compras, Inventario, Tesorería, Facturación, Restaurante, Contabilidad VEN-NIF, Impuestos SENIAT, Configuración y Licencias):
   - Se debe verificar si el procedimiento de usuario cambió.
   - Si cambió, se debe agregar o actualizar la guía correspondiente en `USER_GUIDES` dentro de [userManualData.ts](file:///f:/Desarrollo/EroApp/packages/shared/src/data/userManualData.ts) y ejecutar `pnpm --filter @ero/shared build`.
   - Se debe actualizar el Diagrama de Flujo de Datos (DFD) correspondiente en [docs/dfd/](file:///f:/Desarrollo/EroApp/docs/dfd/) (y el diagrama de contexto en `docs/dfd/README.md` si se añade un nuevo módulo o integración externa).
2. **Cambios en la Base de Datos (Tablas, Columnas, Vistas o Llaves Foráneas)**:
   - Siempre que se cree, modifique o elimine una tabla, vista SQL, relación (FK) o columna relevante, se debe actualizar el Diagrama Entidad-Relación correspondiente en [docs/erd/](file:///f:/Desarrollo/EroApp/docs/erd/) (y el resumen en `docs/erd/README.md` si cambia el núcleo o los conteos).
3. **Nuevos Estados, Banderas (Badges) o Códigos**:
   - Si se añade un nuevo valor de `status`, `type` o terminología técnica (ej. `DRAFT`, `POSTED`, `LOCKED`, `TRIAL`, `REI`, `IGTF`), debe incorporarse de inmediato en `BADGE_DICTIONARY` con su significado en español, contexto y variante de color.
4. **Nuevas Reglas de Negocio o Parámetros de Configuración**:
   - Si se añade una regla en `business_rules`, configuración fiscal o de licenciamiento, debe explicarse en `BUSINESS_RULES_EXPLANATION` indicando su base legal, propósito, impacto operativo y consecuencias en auditoría.
5. **Formato del Manual Descargable (.md y PDF)**:
   - Toda nueva guía debe integrarse en la estructura del manual descargable para que los usuarios y contadores puedan exportar la documentación actualizada en Markdown y PDF.

### Convenciones de Diagramas Mermaid
- En `flowchart LR` / `flowchart TD`, citar siempre entre comillas los textos de nodos con paréntesis, corchetes, barras o dos puntos (`id["Texto (Info)"]`).
- En `erDiagram`, usar únicamente nombres de tablas/columnas reales y notación Mermaid válida (`||--o{`, `||--|{`, `}o--||`).
- No usar etiquetas HTML dentro de los nodos de Mermaid.

### Estilo de Redacción de la Ayuda
- Lenguaje claro, profesional y orientado a negocios/operaciones en Venezuela.
- Citas a la normativa correspondiente cuando aplique (Código de Comercio, SENIAT, VEN-NIF / NIIF para PYMES, Ley de IGTF, etc.).
- Estructura paso a paso con advertencias y consejos (`tip`).
- Cumplimiento estricto de las reglas visuales de `erp-frontend-style.md` (sin emojis en el código ni en la UI, radios `rounded-lg`, iconos `<= w-5 h-5`).
