# Artist Website — Parametrizable & Cloud-Backed Music Platform

Plataforma web editorial diseñada para artistas independientes, impulsada por **Arquitectura Hexagonal (Ports & Adapters)**, principio **Content-as-Code** con validación estricta mediante Zod, almacenamiento multimedia desacoplado en la nube (**Google Drive REST API v3** / S3-Compatible / Local), reproducción con caché local en el navegador (`CacheStorage`) y un **Estudio de Administración Local (`Local Studio`)**.

> **Instancia de Demostración incluida:** **Yomán** (*Songwriter · Spoken Word & Indie Narrative*).

---

## Características principales

- **Arquitectura Hexagonal (Ports & Adapters):** Desacopla el dominio del catálogo (`CatalogRepositoryPort`) y del almacenamiento multimedia (`MediaStoragePort`). Permite alternar entre **Google Drive API v3**, almacenamiento compatible con **S3 (Cloudflare R2 / GCS / AWS)** o sistema de archivos local mediante variables de entorno, sin modificar la lógica de negocio.
- **Almacenamiento Multimedia Zero-Cost (Google Drive API v3):** Sincroniza carpetas de álbumes y singles desde Google Drive, evita subidas duplicadas mediante verificación previa y entrega streaming directo con soporte de *HTTP Range Requests*.
- **Caché Inteligente en el Navegador (`CacheStorage`):** El reproductor nativo descarga cada pista bajo demanda una sola vez (`STREAMED`) y la sirve localmente en reproducciones posteriores (`CACHED`), eliminando latencia y consumo repetido de ancho de banda.
- **Estética Editorial & Tema Adaptativo:** Diseño minimalista inspirado en catálogos discográficos editoriales con soporte nativo para `@media (prefers-color-scheme: dark)` y conmutador manual persistente (`AUTO` / `LIGHT` / `DARK`).
- **Discografía Dinámica y Reproductor Híbrido:** Filtrado por formato (`ALL`, `ALBUM`, `SINGLE`, `EP`, `SESSIONS`), fichas técnicas por lanzamiento (`/discography/[slug]`) y carga diferida (*click-to-load*) de reproductores externos.
- **Modo Administrador (`Local Studio`):** Interfaz visual en `/admin` (disponible en entorno local controlado) para importar carpetas de Drive, editar identidad del artista, personalizar layout y gestionar lanzamientos.
- **Script CLI de Ingesta Automática (`npm run ingest`):** Analiza carpetas locales con pistas y portadas, extrae metadatos ID3/Vorbis, optimiza imágenes a `.webp` y genera el JSON del lanzamiento.

---

## Arquitectura y seguridad

El sistema separa estrictamente el **entorno de autoría/administración** del **sitio público compilado**:

1. **Validación de Contratos (Zod):** Todo archivo en `content/` se valida antes de compilar (`npm run validate:content`).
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
└── tests/                    # Pruebas unitarias de seguridad (Vitest)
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

## Licencia

Distribuido bajo licencia MIT. Consulta el archivo LICENSE para más detalles.
