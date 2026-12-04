# Artist Website — Parametrizable & Cloud-Backed Music Platform

Plataforma web editorial diseñada para artistas independientes, impulsada por **Arquitectura Hexagonal (Ports & Adapters)**, principio **Content-as-Code** con validación estricta mediante Zod, almacenamiento multimedia desacoplado en la nube (**Google Drive REST API v3** / S3-Compatible / Local), reproducción con caché local en el navegador (`CacheStorage`) y un **Estudio de Administración Local (`Local Studio`)**.

> **Instancia de Demostración incluida:** **Yomán** (*Songwriter · Spoken Word & Indie Narrative*).

---

## Problema que resuelve

Los artistas independientes suelen depender de plantillas genéricas, plataformas de terceros con publicidad o backends pesados y costosos para publicar su discografía. Al mismo tiempo, las soluciones simples acoplan la interfaz visual a un proveedor específico, mezclan el panel de edición con el sitio público o carecen de controles de integridad sobre los archivos y datos del catálogo.

Este proyecto aborda ese problema desde su arquitectura y sus mecanismos técnicos para dar a los artistas control sobre su catálogo, su identidad visual y sus archivos multimedia:

- **Arquitectura Hexagonal (`Ports & Adapters`) y contenedor por entorno (`src/core/container.ts`):** Separa el dominio del catálogo (`CatalogRepositoryPort`) y del almacenamiento multimedia (`MediaStoragePort`) respecto de las implementaciones concretas (`GoogleDriveStorageAdapter`, `GoogleDriveCatalogAdapter`, adaptadores S3/compatibles y almacenamiento local), permitiendo cambiar de proveedor sin reescribir la aplicación.
- **Modelo `Content-as-Code` con validación estricta:** Centraliza la identidad del artista, la configuración visual y los lanzamientos en archivos JSON (`content/artist.json`, `content/layout.json`, `content/releases/*.json`) verificados mediante esquemas Zod (`src/security/schemas.ts`) y auditorías de contenido (`scripts/validate-content.ts`) antes de compilar.
- **Aislamiento de autoría y build estático (`Local Studio` + `prepare-pages-build.ts`):** Mantiene las herramientas de gestión y sincronización en un entorno local controlado (`npm run studio`, `/admin` y endpoints de administración) y las excluye al generar el sitio público estático, reduciendo superficie de exposición en producción.
- **Seguridad en datos y cargas multimedia:** Aplica sanitización de URLs y `slugs` (`src/security/url-sanitizer.ts`), inspección de cabeceras binarias (*magic numbers*) y procesamiento de imágenes con `sharp` para evitar archivos corruptos o peligrosos y mantener portadas optimizadas.
- **Entrega eficiente y caché en cliente (`src/lib/audio-cache.ts` y `CacheStorage`):** Combina almacenamiento externo para binarios con resolución en cliente y caché local en el navegador para que el artista ofrezca reproducción ágil sin depender de servidores de streaming propios ni repetir descargas innecesarias.

---

## Características principales

- **Arquitectura Hexagonal (Ports & Adapters):** Desacopla el dominio del catálogo (`CatalogRepositoryPort`) y del almacenamiento multimedia (`MediaStoragePort`). Permite alternar entre **Google Drive API v3**, almacenamiento compatible con **S3 (Cloudflare R2 / GCS / AWS)** o sistema de archivos local mediante variables de entorno, sin modificar la lógica de negocio.
- **Almacenamiento Multimedia Zero-Cost (Google Drive API v3):** Sincroniza carpetas de álbumes y singles desde Google Drive, evita subidas duplicadas mediante verificación previa y entrega streaming directo con soporte de *HTTP Range Requests*.
- **Caché Inteligente en el Navegador (`CacheStorage`):** El reproductor nativo descarga cada pista bajo demanda una sola vez (`STREAMED`) y la sirve localmente en reproducciones posteriores (`CACHED`), eliminando latencia y consumo repetido de ancho de banda.
- **Estética Editorial & Tema Adaptativo:** Diseño minimalista inspirado en catálogos discográficos editoriales con soporte nativo para `@media (prefers-color-scheme: dark)` y conmutador manual persistente (`AUTO` / `LIGHT` / `DARK`).
- **Discografía Dinámica y Reproductor Híbrido:** Filtrado por formato (`ALL`, `ALBUM`, `SINGLE`, `EP`, `SESSIONS`), fichas técnicas por lanzamiento (`/discography/[slug]`) y carga diferida (*click-to-load*) de reproductores externos.
- **Modo Administrador (`Local Studio`):** Interfaz visual en `/admin` (disponible en entorno local controlado) para importar carpetas de Drive, sincronizar el catálogo desde la nube, editar identidad del artista, personalizar layout y gestionar lanzamientos.
- **Script CLI de Ingesta Automática (`npm run ingest`):** Analiza carpetas locales con pistas y portadas, extrae metadatos ID3/Vorbis, optimiza imágenes a `.webp` y genera el JSON del lanzamiento.

---

## Arquitectura y seguridad

El sistema separa estrictamente el **entorno de autoría/administración** del **sitio público compilado**:

1. **Validación de Contratos (Zod):** Todo archivo en `content/` se valida antes de compilar (`npm run validate:content`), incluyendo rutas locales, URLs HTTPS y referencias `gdrive://audio/<id>`.
2. **Inspección Binaria de Archivos (`sharp` + Magic Numbers):** Los archivos subidos verifican sus cabeceras binarias reales (`RIFF/WAVE`, `ID3/MP3`, `fLaC`, `OggS`, `JPEG`, `PNG`, `WebP`), re-codifican portadas a `.webp` y eliminan metadatos EXIF sensibles.
3. **Defensa contra XSS y Path Traversal:** Sanitización estricta de `slugs`, lista blanca de protocolos (`https:`, `mailto:`) y dominios de *embeds*.
4. **Políticas HTTP (`public/_headers`):** Configuración lista con `Content-Security-Policy`, `X-Frame-Options: DENY` y `X-Content-Type-Options: nosniff`.

---

## Estructura del proyecto

```text
artist-website/
├── content/                  # Datos del artista y discografía (Content-as-Code)
│   ├── artist.json           # Identidad, fotografía, biografía y redes
│   ├── layout.json           # Configuración declarativa del diseño
│   └── releases/             # Lanzamientos en formato JSON
├── inbox/                    # Carpeta temporal para ingesta CLI local
├── public/                   # Activos públicos estáticos, SVG y _headers
├── scripts/                  # Automatización CLI (ingesta, validación, build público)
├── src/
│   ├── components/           # Componentes modulares bajo SRP (Admin, Discografía, UI)
│   ├── core/                 # Núcleo Hexagonal
│   │   ├── adapters/         # Implementaciones (Google Drive v3, S3, Local)
│   │   ├── ports/            # Contratos (MediaStoragePort, CatalogRepositoryPort)
│   │   └── container.ts      # Inyección de dependencias por entorno (.env)
│   ├── layouts/              # Plantilla base con gestión de tema y SEO/OpenGraph
│   ├── lib/                  # Motor de caché de audio en navegador (CacheStorage)
│   ├── pages/                # Rutas públicas y estudio de administración (/admin)
│   ├── security/             # Esquemas Zod, sanitizador de URLs y guardián de uploads
│   └── styles/               # Tokens de diseño editorial (Light/Dark)
└── tests/                    # Pruebas unitarias de seguridad (Vitest)                   # Pruebas unitarias de seguridad (Vitest)
```

---

## Instalación y uso

### 1. Instalar dependencias

```bash
npm install
```

### 2. Ejecutar pruebas de seguridad y validación de datos

```bash
npm test
npm run validate:content
```

### 3. Iniciar servidor de desarrollo público

```bash
npm run dev
```

### 4. Iniciar Modo Administrador (Local Studio)

```bash
npm run studio
```

Abrir [http://127.0.0.1:4321/admin](http://127.0.0.1:4321/admin).

### 5. Ingestar un nuevo lanzamiento desde carpeta local

Coloca los archivos `.mp3`/`.wav`/`.flac` y una imagen `cover.jpg` dentro de `inbox/mi-nuevo-ep/` y ejecuta:

```bash
npm run ingest -- --dir inbox/mi-nuevo-ep --category EP --era "New Cycle"
```

---

## Conclusiones y mejoras pendientes

### Conclusiones

Desacoplar la referencia de audio (gdrive://audio/<id>) de la resolución con la clave pública en el cliente evita filtrar credenciales en los archivos JSON y simplifica la sincronización entre Google Drive y el repositorio.

Validar tanto los esquemas Zod (src/security/schemas.ts) como las rutas en scripts/validate-content.ts permite detectar errores de formato antes de compilar el sitio estático.

Configurar site y base en astro.config.mjs es indispensable para que los estilos y recursos generados por Astro carguen correctamente cuando el sitio se publica en una subruta de GitHub Pages.

### Qué se puede mejorar

Configuración de base por entorno o variable: Hacer que astro.config.mjs lea la ruta base desde variable de entorno (con fallback para desarrollo local y GitHub Pages) en lugar de depender de edición manual antes de compilar.

Manejo de cuotas y límites de Google Drive API: Añadir reintentos con backoff, mensajes de error más descriptivos y controles ante límites de cuota o archivos restringidos en Google Drive.

Gestión de caché en el navegador: Incorporar control de versión o limpieza selectiva de CacheStorage (artist-audio-cache-v1) cuando se actualice una pista o cambie la fuente en Drive.

Pruebas automatizadas del flujo de sincronización y build: Ampliar la suite de pruebas para cubrir la normalización de URIs gdrive://audio/<id>, la validación de contenido con referencias de Drive y la generación de rutas con base configurado.

---

## Licencia

Distribuido bajo licencia MIT. Consulta el archivo LICENSE para más detalles.
