import fs from 'node:fs/promises';
import path from 'node:path';
import { parseFile } from 'music-metadata';
import sharp from 'sharp';
import { sanitizeSlug } from '../src/security/url-sanitizer';
import { validateAudioBuffer, validateImageBuffer, resolveSafeTargetPath } from '../src/security/upload-guard';
import { ReleaseSchema } from '../src/security/schemas';

function formatDuration(seconds?: number): string {
    if (!seconds || Number.isNaN(seconds)) return '00:00';
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function getArg(flag: string, fallback?: string): string | undefined {
    const idx = process.argv.indexOf(flag);
    return idx !== -1 && process.argv[idx + 1] ? process.argv[idx + 1] : fallback;
}

async function runIngest() {
    const inputDir = getArg('--dir');
    if (!inputDir) {
        throw new Error('Debes indicar la carpeta de entrada: npm run ingest -- --dir inbox/mi-album');
    }

    const category = (getArg('--category', 'ALBUM') as 'ALBUM' | 'SINGLE' | 'EP' | 'SESSIONS');
    const era = getArg('--era', 'Current Cycle')!;
    const spotifyUrl = getArg('--spotify', 'https://open.spotify.com/');

    const entries = await fs.readdir(inputDir);
    const audioExtensions = new Set(['.mp3', '.wav', '.flac', '.m4a', '.ogg']);
    const imageExtensions = new Set(['.jpg', '.jpeg', '.png', '.webp']);

    const audioFiles = entries
        .filter((f) => audioExtensions.has(path.extname(f).toLowerCase()))
        .sort();
    const imageFile = entries.find((f) => imageExtensions.has(path.extname(f).toLowerCase()));

    if (audioFiles.length === 0) {
        throw new Error(`No se encontraron archivos de audio válidos en ${inputDir}`);
    }
    if (!imageFile) {
        throw new Error(`No se encontró imagen de portada (jpg/png/webp) en ${inputDir}`);
    }

    const tracks = [];
    let inferredAlbumTitle = path.basename(inputDir);
    let inferredYear = String(new Date().getFullYear());

    for (let i = 0; i < audioFiles.length; i++) {
        const fileName = audioFiles[i]!;
        const fullAudioPath = path.join(inputDir, fileName);
        const buffer = await fs.readFile(fullAudioPath);

        // 1. Validación binaria de seguridad
        const validatedAudio = await validateAudioBuffer(buffer);

        const metadata = await parseFile(fullAudioPath);
        if (i === 0 && metadata.common.album) {
            inferredAlbumTitle = metadata.common.album;
        }
        if (i === 0 && metadata.common.year) {
            inferredYear = String(metadata.common.year);
        }

        const trackNum = String(metadata.common.track.no ?? i + 1).padStart(2, '0');
        const cleanTitle = metadata.common.title ?? path.parse(fileName).name.replace(/^\d+[\s.-]*/, '');
        const duration = formatDuration(metadata.format.duration);

        // 2. Copiar archivo de audio validado a public/audio/
        const baseSlugForAudio = sanitizeSlug(getArg('--title', inferredAlbumTitle)!);
        const targetAudioPath = resolveSafeTargetPath(
            'public/audio',
            `${baseSlugForAudio}-${trackNum}`,
            validatedAudio.extension
        );
        await fs.writeFile(targetAudioPath, validatedAudio.buffer);
        const publicAudioUrl = `/audio/${path.basename(targetAudioPath)}`;

        tracks.push({
            number: trackNum,
            title: cleanTitle,
            duration,
            previewAudio: publicAudioUrl
        });
    }

    const title = getArg('--title', inferredAlbumTitle)!;
    const slug = sanitizeSlug(title);

    // 3. Validar, sanitizar (eliminar EXIF) y convertir portada a WebP
    const rawCoverBuffer = await fs.readFile(path.join(inputDir, imageFile));
    await validateImageBuffer(rawCoverBuffer);

    const targetCoverPath = resolveSafeTargetPath('public/assets/covers', slug, 'webp');
    await sharp(rawCoverBuffer)
        .resize(1000, 1000, { fit: 'cover' })
        .webp({ quality: 88 })
        .toFile(targetCoverPath);

    // 4. Construir y validar JSON contra ReleaseSchema con reproductor nativo vinculado
    const releaseObject = ReleaseSchema.parse({
        id: slug,
        slug,
        title,
        category,
        status: 'RELEASED',
        releaseDate: `${inferredYear}.01.01 release`,
        era,
        cover: `/assets/covers/${slug}.webp`,
        description: `Lanzamiento ingestado automáticamente (${tracks.length} pistas).`,
        player: {
            type: 'native',
            localPreviewAudio: tracks[0]?.previewAudio
        },
        tracks,
        externalLinks: [
            { label: 'Escuchar en Spotify', url: spotifyUrl }
        ]
    });

    const targetJsonPath = resolveSafeTargetPath('content/releases', `${inferredYear}-${slug}`, 'json');
    await fs.writeFile(targetJsonPath, JSON.stringify(releaseObject, null, 2), 'utf-8');

    console.log(`\n✔ Ingesta completada con éxito:`);
    console.log(`  - Portada sanitizada: ${targetCoverPath}`);
    console.log(`  - Audio copiado:      ${tracks[0]?.previewAudio}`);
    console.log(`  - JSON generado:      ${targetJsonPath}`);
}

runIngest().catch((err) => {
    console.error('\n✖ ERROR EN INGESTA AUTOMÁTICA:');
    console.error((err as Error).message);
    process.exit(1);
});
