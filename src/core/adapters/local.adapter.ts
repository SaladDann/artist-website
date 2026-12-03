import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import type {
    MediaCategory,
    MediaStoragePort,
    RemoteMediaItem,
    RemoteReleaseFolder,
    UploadMediaInput,
    UploadMediaResult
} from '../ports/storage.port';
import type { CatalogRepositoryPort } from '../ports/catalog.port';
import {
    ArtistSchema,
    LayoutSchema,
    ReleaseSchema,
    type ArtistConfig,
    type LayoutConfig,
    type ReleaseItem
} from '../../security/schemas';
import {
    validateImageBuffer,
    validateAudioBuffer,
    resolveSafeTargetPath
} from '../../security/upload-guard';

export class LocalStorageAdapter implements MediaStoragePort {
    readonly providerName = 'local-filesystem';
    private readonly publicDir: string;

    constructor(publicDir = 'public') {
        this.publicDir = publicDir;
    }

    async listRemoteFolders(): Promise<{
        folders: RemoteReleaseFolder[];
        looseFiles: RemoteMediaItem[];
    }> {
        const looseFiles = await this.listRemoteMedia();
        return { folders: [], looseFiles };
    }

    async listRemoteMedia(): Promise<RemoteMediaItem[]> {
        const folders: Array<{ dir: string; cat: MediaCategory }> = [
            { dir: 'assets/covers', cat: 'cover' },
            { dir: 'assets/artist', cat: 'artist' },
            { dir: 'audio', cat: 'audio' }
        ];
        const results: RemoteMediaItem[] = [];

        for (const { dir, cat } of folders) {
            const fullDir = path.join(this.publicDir, dir);
            try {
                const files = await fs.readdir(fullDir);
                for (const name of files) {
                    const stat = await fs.stat(path.join(fullDir, name));
                    if (!stat.isFile()) continue;
                    results.push({
                        storageKey: `${dir}/${name}`,
                        name,
                        category: cat,
                        mimeType: cat === 'audio' ? 'audio/mpeg' : 'image/webp',
                        sizeBytes: stat.size,
                        publicUrl: `/${dir}/${name}`
                    });
                }
            } catch {
                // Carpeta aún no creada en disco
            }
        }

        return results;
    }

    async existsInStorage(
        storageKeyOrName: string
    ): Promise<{ exists: boolean; publicUrl?: string; storageKey?: string }> {
        const cleanRel = storageKeyOrName.replace(/^\/+/, '');
        const fullPath = path.resolve(this.publicDir, cleanRel);
        try {
            await fs.access(fullPath);
            return {
                exists: true,
                publicUrl: `/${cleanRel.replace(/\\/g, '/')}`,
                storageKey: cleanRel
            };
        } catch {
            return { exists: false };
        }
    }

    async downloadMedia(storageKey: string): Promise<Buffer> {
        const cleanRel = storageKey.replace(/^\/+/, '');
        const fullPath = path.resolve(this.publicDir, cleanRel);
        return fs.readFile(fullPath);
    }

    async uploadMedia(input: UploadMediaInput): Promise<UploadMediaResult> {
        const { buffer, category, slug, skipIfExists = true } = input;

        if (category === 'artist' || category === 'cover') {
            await validateImageBuffer(buffer);
            const subDir = category === 'artist' ? 'assets/artist' : 'assets/covers';
            const targetDir = path.join(this.publicDir, subDir);
            await fs.mkdir(targetDir, { recursive: true });

            const targetPath = resolveSafeTargetPath(targetDir, slug, 'webp');
            const fileName = path.basename(targetPath);

            if (skipIfExists) {
                const existing = await this.existsInStorage(`${subDir}/${fileName}`);
                if (existing.exists && existing.publicUrl && existing.storageKey) {
                    return {
                        publicUrl: existing.publicUrl,
                        storageKey: existing.storageKey,
                        bytes: buffer.byteLength,
                        mimeType: 'image/webp',
                        alreadyExisted: true
                    };
                }
            }

            const size = category === 'artist' ? 800 : 1000;
            const processed = await sharp(buffer)
                .resize(size, size, { fit: 'cover' })
                .webp({ quality: 88 })
                .toBuffer();

            await fs.writeFile(targetPath, processed);

            return {
                publicUrl: `/${subDir}/${fileName}`,
                storageKey: `${subDir}/${fileName}`,
                bytes: processed.byteLength,
                mimeType: 'image/webp',
                alreadyExisted: false
            };
        }

        if (category === 'audio') {
            const validated = await validateAudioBuffer(buffer);
            const targetDir = path.join(this.publicDir, 'audio');
            await fs.mkdir(targetDir, { recursive: true });

            const targetPath = resolveSafeTargetPath(targetDir, slug, validated.extension);
            const fileName = path.basename(targetPath);

            if (skipIfExists) {
                const existing = await this.existsInStorage(`audio/${fileName}`);
                if (existing.exists && existing.publicUrl && existing.storageKey) {
                    return {
                        publicUrl: existing.publicUrl,
                        storageKey: existing.storageKey,
                        bytes: validated.buffer.byteLength,
                        mimeType: validated.detectedMime,
                        alreadyExisted: true
                    };
                }
            }

            await fs.writeFile(targetPath, validated.buffer);

            return {
                publicUrl: `/audio/${fileName}`,
                storageKey: `audio/${fileName}`,
                bytes: validated.buffer.byteLength,
                mimeType: validated.detectedMime,
                alreadyExisted: false
            };
        }

        throw new Error(`Categoría multimedia no soportada: ${category}`);
    }
}

export class LocalCatalogAdapter implements CatalogRepositoryPort {
    readonly providerName = 'local-json-content';
    private readonly contentDir: string;

    constructor(contentDir = 'content') {
        this.contentDir = contentDir;
    }

    async getArtist(): Promise<ArtistConfig> {
        const raw = await fs.readFile(path.join(this.contentDir, 'artist.json'), 'utf-8');
        return ArtistSchema.parse(JSON.parse(raw));
    }

    async saveArtist(config: ArtistConfig): Promise<void> {
        const validated = ArtistSchema.parse(config);
        await fs.writeFile(
            path.join(this.contentDir, 'artist.json'),
            JSON.stringify(validated, null, 2),
            'utf-8'
        );
    }

    async getLayout(): Promise<LayoutConfig> {
        const raw = await fs.readFile(path.join(this.contentDir, 'layout.json'), 'utf-8');
        return LayoutSchema.parse(JSON.parse(raw));
    }

    async saveLayout(config: LayoutConfig): Promise<void> {
        const validated = LayoutSchema.parse(config);
        await fs.writeFile(
            path.join(this.contentDir, 'layout.json'),
            JSON.stringify(validated, null, 2),
            'utf-8'
        );
    }

    async listReleases(): Promise<ReleaseItem[]> {
        const releasesDir = path.join(this.contentDir, 'releases');
        const entries = await fs.readdir(releasesDir);
        const items: ReleaseItem[] = [];

        for (const file of entries) {
            if (!file.endsWith('.json')) continue;
            const raw = await fs.readFile(path.join(releasesDir, file), 'utf-8');
            items.push(ReleaseSchema.parse(JSON.parse(raw)));
        }

        return items.sort((a, b) => b.releaseDate.localeCompare(a.releaseDate));
    }

    async getReleaseBySlug(slug: string): Promise<ReleaseItem | undefined> {
        const all = await this.listReleases();
        return all.find((r) => r.slug === slug);
    }

    async saveRelease(release: ReleaseItem): Promise<void> {
        const validated = ReleaseSchema.parse(release);
        const releasesDir = path.join(this.contentDir, 'releases');

        const entries = await fs.readdir(releasesDir);
        for (const file of entries) {
            if (!file.endsWith('.json')) continue;
            const fullPath = path.join(releasesDir, file);
            const raw = JSON.parse(await fs.readFile(fullPath, 'utf-8'));
            if (raw.slug === validated.slug) {
                await fs.unlink(fullPath);
            }
        }

        const yearPrefix = validated.releaseDate.slice(0, 4).replace(/\D/g, '') || '2026';
        const targetPath = resolveSafeTargetPath(
            releasesDir,
            `${yearPrefix}-${validated.slug}`,
            'json'
        );

        await fs.writeFile(targetPath, JSON.stringify(validated, null, 2), 'utf-8');
    }

    async deleteRelease(slug: string): Promise<void> {
        const releasesDir = path.join(this.contentDir, 'releases');
        const entries = await fs.readdir(releasesDir);

        let deleted = false;
        for (const file of entries) {
            if (!file.endsWith('.json')) continue;
            const fullPath = path.join(releasesDir, file);
            const raw = JSON.parse(await fs.readFile(fullPath, 'utf-8'));
            if (raw.slug === slug) {
                await fs.unlink(fullPath);
                deleted = true;
            }
        }

        if (!deleted) {
            throw new Error(`No se encontró ningún lanzamiento con el slug "${slug}".`);
        }
    }
}
