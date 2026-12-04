import fs from 'node:fs/promises';
import path from 'node:path';
import {
    ArtistSchema,
    LayoutSchema,
    ReleaseSchema
} from '../src/security/schemas';

async function hasLocalMediaFiles(publicDir: string): Promise<boolean> {
    const mediaDirs = [
        path.join(publicDir, 'assets', 'artist'),
        path.join(publicDir, 'assets', 'covers'),
        path.join(publicDir, 'audio')
    ];

    for (const dir of mediaDirs) {
        try {
            const entries = await fs.readdir(dir);
            const realFiles = entries.filter((name) => name !== '.gitkeep');
            if (realFiles.length > 0) return true;
        } catch {
            // Carpeta no existe en entorno CI limpio
        }
    }

    return false;
}

async function assertAssetReference(
    assetPath: string,
    publicDir: string,
    enforceLocalPresence: boolean
) {
    if (!assetPath) return;

    const trimmed = assetPath.trim();

    if (/^gdrive:\/\/audio\/[a-zA-Z0-9_-]+$/.test(trimmed)) {
        return;
    }

    // URLs remotas (Google Drive, S3, CDN) son válidas por esquema
    if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
        return;
    }

    if (!trimmed.startsWith('/')) {
        throw new Error(`Ruta relativa inválida (debe iniciar con "/"): ${assetPath}`);
    }

    // En CI sin multimedia local (.gitignore), no fallar por binarios excluidos
    if (!enforceLocalPresence) return;

    const normalized = trimmed.replace(/^\/+/, '');
    const fullPath = path.join(publicDir, normalized);

    try {
        await fs.access(fullPath);
    } catch {
        throw new Error(`Activo local referenciado no encontrado en disco: ${assetPath}`);
    }
}

async function main() {
    const rootDir = process.cwd();
    const contentDir = path.join(rootDir, 'content');
    const publicDir = path.join(rootDir, 'public');

    console.log('Iniciando auditoría de integridad de contenido...');
    const enforceLocalPresence = await hasLocalMediaFiles(publicDir);

    if (!enforceLocalPresence) {
        console.log('ℹ Modo CI sin binarios locales detectado: validando contratos Zod y rutas.');
    }

    // 1. Validar artist.json
    const artistRaw = JSON.parse(
        await fs.readFile(path.join(contentDir, 'artist.json'), 'utf-8')
    );
    const artist = ArtistSchema.parse(artistRaw);
    await assertAssetReference(artist.visualIdentity.heroPhoto, publicDir, enforceLocalPresence);

    // 2. Validar layout.json
    const layoutRaw = JSON.parse(
        await fs.readFile(path.join(contentDir, 'layout.json'), 'utf-8')
    );
    LayoutSchema.parse(layoutRaw);

    // 3. Validar cada lanzamiento en content/releases/
    const releasesDir = path.join(contentDir, 'releases');
    const files = await fs.readdir(releasesDir);
    const slugs = new Set<string>();
    let releaseCount = 0;

    for (const file of files) {
        if (!file.endsWith('.json')) continue;
        const raw = JSON.parse(
            await fs.readFile(path.join(releasesDir, file), 'utf-8')
        );
        const release = ReleaseSchema.parse(raw);

        if (slugs.has(release.slug)) {
            throw new Error(`Slug duplicado detectado en discografía: "${release.slug}"`);
        }
        slugs.add(release.slug);

        await assertAssetReference(release.cover, publicDir, enforceLocalPresence);

        if (release.player?.localPreviewAudio) {
            await assertAssetReference(
                release.player.localPreviewAudio,
                publicDir,
                enforceLocalPresence
            );
        }

        for (const track of release.tracks) {
            if (track.previewAudio) {
                await assertAssetReference(
                    track.previewAudio,
                    publicDir,
                    enforceLocalPresence
                );
            }
        }

        releaseCount++;
    }

    console.log(
        `✔ Validación superada con éxito: artist.json, layout.json y ${releaseCount} lanzamiento(s) verificados.`
    );
}

main().catch((err) => {
    console.error('\n ERROR DE VALIDACIÓN DE CONTENIDO:');
    console.error(err.message);
    process.exit(1);
});
