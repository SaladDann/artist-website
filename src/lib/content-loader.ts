import fs from 'node:fs/promises';
import path from 'node:path';
import {
    ArtistSchema,
    LayoutSchema,
    ReleaseSchema,
    type ArtistConfig,
    type LayoutConfig,
    type ReleaseItem
} from '../security/schemas';

export async function getArtistConfig(): Promise<ArtistConfig> {
    const raw = JSON.parse(await fs.readFile(path.resolve('content/artist.json'), 'utf-8'));
    return ArtistSchema.parse(raw);
}

export async function getLayoutConfig(): Promise<LayoutConfig> {
    const raw = JSON.parse(await fs.readFile(path.resolve('content/layout.json'), 'utf-8'));
    return LayoutSchema.parse(raw);
}

export async function getAllReleases(): Promise<ReleaseItem[]> {
    const releasesDir = path.resolve('content/releases');
    const files = (await fs.readdir(releasesDir)).filter((f) => f.endsWith('.json'));

    const releases: ReleaseItem[] = [];
    for (const file of files) {
        const raw = JSON.parse(await fs.readFile(path.join(releasesDir, file), 'utf-8'));
        releases.push(ReleaseSchema.parse(raw));
    }

    // Ordenar cronológicamente (más recientes / próximos primero)
    return releases.sort((a, b) => b.releaseDate.localeCompare(a.releaseDate));
}
