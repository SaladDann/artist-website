import crypto from 'node:crypto';
import { parseBuffer } from 'music-metadata';
import type {
    CatalogRepositoryPort,
    CloudCatalogSyncResult
} from '../ports/catalog.port';
import type { MediaStoragePort } from '../ports/storage.port';
import {
    ArtistSchema,
    LayoutSchema,
    ReleaseSchema,
    type ArtistConfig,
    type LayoutConfig,
    type ReleaseItem
} from '../../security/schemas';
import { sanitizeSlug } from '../../security/url-sanitizer';

interface GoogleDriveCatalogConfig {
    clientEmail: string;
    privateKey: string;
    folderId: string;
    apiKey: string;
}

const FOLDER_MIME = 'application/vnd.google-apps.folder';
const METADATA_FOLDER_NAME = '_metadata';

function formatSecondsToMmSs(totalSeconds?: number): string {
    if (!totalSeconds || !Number.isFinite(totalSeconds) || totalSeconds <= 0) {
        return '03:00';
    }
    const rounded = Math.round(totalSeconds);
    const mins = Math.floor(rounded / 60);
    const secs = rounded % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function parseFolderYearAndTitle(folderName: string): { year: string; cleanTitle: string } {
    const trimmed = folderName.trim();
    const match = trimmed.match(/^((?:19|20)\d{2})[\s._-]+(.+)$/);
    if (match && match[1] && match[2]) {
        return {
            year: match[1],
            cleanTitle: match[2].trim()
        };
    }
    return {
        year: new Date().getFullYear().toString(),
        cleanTitle: trimmed
    };
}

function cleanTrackDisplayTitle(fileName: string, fallback: string): string {
    const cleaned = fileName
        .replace(/\.[^.]+$/, '')
        .replace(/^audio-[a-z0-9-]+-\d+-?/i, '')
        .replace(/^\d+[\s._-]+/, '')
        .replace(/[-_]+/g, ' ')
        .trim();

    return cleaned || fallback;
}

export class GoogleDriveCatalogAdapter implements CatalogRepositoryPort {
    readonly providerName = 'google-drive-catalog-sync';
    private readonly localCatalog: CatalogRepositoryPort;
    private readonly mediaStorage: MediaStoragePort;
    private readonly clientEmail: string;
    private readonly privateKey: string;
    private readonly rootFolderId: string;

    constructor(
        localCatalog: CatalogRepositoryPort,
        mediaStorage: MediaStoragePort,
        config?: Partial<GoogleDriveCatalogConfig>
    ) {
        this.localCatalog = localCatalog;
        this.mediaStorage = mediaStorage;

        const clientEmail = config?.clientEmail || process.env.GDRIVE_CLIENT_EMAIL;
        const rawKey = config?.privateKey || process.env.GDRIVE_PRIVATE_KEY;
        const rawFolderId = config?.folderId || process.env.GDRIVE_FOLDER_ID;

        if (!clientEmail || !rawKey || !rawFolderId) {
            throw new Error(
                'Faltan credenciales de Google Drive para GoogleDriveCatalogAdapter.'
            );
        }

        this.clientEmail = clientEmail.trim();
        this.privateKey = rawKey.replace(/\\n/g, '\n');
        this.rootFolderId = rawFolderId.replace(/^.*\/folders\//, '').split(/[/?#]/)[0]?.trim() || '';
    }

    private async getAccessToken(): Promise<string> {
        const now = Math.floor(Date.now() / 1000);
        const header = { alg: 'RS256', typ: 'JWT' };
        const claimSet = {
            iss: this.clientEmail,
            scope: 'https://www.googleapis.com/auth/drive',
            aud: 'https://oauth2.googleapis.com/token',
            exp: now + 3600,
            iat: now
        };

        const encodeB64Url = (obj: object) =>
            Buffer.from(JSON.stringify(obj)).toString('base64url');

        const unsignedJwt = `${encodeB64Url(header)}.${encodeB64Url(claimSet)}`;
        const signer = crypto.createSign('RSA-SHA256');
        signer.update(unsignedJwt);
        const signature = signer.sign(this.privateKey, 'base64url');
        const assertion = `${unsignedJwt}.${signature}`;

        const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
                assertion
            })
        });

        if (!tokenRes.ok) {
            throw new Error(`Error OAuth2 Drive Catalog: ${await tokenRes.text()}`);
        }

        const tokenData = (await tokenRes.json()) as { access_token: string };
        return tokenData.access_token;
    }

    private async detectAudioDurationFromDrive(
        fileId: string,
        mimeType: string,
        fallbackDuration?: string
    ): Promise<string> {
        if (fallbackDuration && fallbackDuration !== '03:00') {
            return fallbackDuration;
        }

        try {
            const buffer = await this.mediaStorage.downloadMedia(fileId);
            const metadata = await parseBuffer(buffer, { mimeType });
            return formatSecondsToMmSs(metadata.format.duration);
        } catch {
            return fallbackDuration || '03:00';
        }
    }

    private async findMetadataFolder(accessToken: string): Promise<string | null> {
        const query = encodeURIComponent(
            `name = '${METADATA_FOLDER_NAME}' and mimeType = '${FOLDER_MIME}' and '${this.rootFolderId}' in parents and trashed = false`
        );

        const searchRes = await fetch(
            `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id)&pageSize=1`,
            { headers: { Authorization: `Bearer ${accessToken}` } }
        );

        if (!searchRes.ok) return null;
        const found = (await searchRes.json()) as { files?: Array<{ id: string }> };
        return found.files?.[0]?.id ?? null;
    }

    private async updateExistingJsonInFolder(
        accessToken: string,
        folderId: string,
        fileName: string,
        data: unknown
    ): Promise<void> {
        const jsonBuffer = Buffer.from(JSON.stringify(data, null, 2), 'utf-8');
        const query = encodeURIComponent(
            `name = '${fileName}' and '${folderId}' in parents and trashed = false`
        );

        const searchRes = await fetch(
            `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id)&pageSize=1`,
            { headers: { Authorization: `Bearer ${accessToken}` } }
        );

        const existingId = searchRes.ok
            ? ((await searchRes.json()) as { files?: Array<{ id: string }> }).files?.[0]?.id
            : undefined;

        if (!existingId) {
            throw new Error(
                `Crea el archivo vacío "${fileName}" dentro de "_metadata/" en tu Google Drive (las Service Accounts no tienen cuota propia para crear archivos nuevos).`
            );
        }

        const updateRes = await fetch(
            `https://www.googleapis.com/upload/drive/v3/files/${existingId}?uploadType=media`,
            {
                method: 'PATCH',
                headers: {
                    Authorization: `Bearer ${accessToken}`,
                    'Content-Type': 'application/json; charset=UTF-8'
                },
                body: new Uint8Array(jsonBuffer)
            }
        );

        if (!updateRes.ok) {
            const errText = await updateRes.text();
            throw new Error(`Error actualizando ${fileName} en Drive: ${errText}`);
        }
    }

    private async readJsonFileIfExists<T>(
        accessToken: string,
        folderId: string,
        fileName: string
    ): Promise<T | null> {
        const query = encodeURIComponent(
            `name = '${fileName}' and '${folderId}' in parents and trashed = false`
        );
        const res = await fetch(
            `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id)&pageSize=1`,
            { headers: { Authorization: `Bearer ${accessToken}` } }
        );
        if (!res.ok) return null;

        const fileId = ((await res.json()) as { files?: Array<{ id: string }> }).files?.[0]?.id;
        if (!fileId) return null;

        const dlRes = await fetch(
            `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`,
            { headers: { Authorization: `Bearer ${accessToken}` } }
        );
        if (!dlRes.ok) return null;

        const rawText = (await dlRes.text()).trim();
        if (!rawText || rawText === '{}') return null;

        return JSON.parse(rawText) as T;
    }

    async getArtist(): Promise<ArtistConfig> {
        return this.localCatalog.getArtist();
    }

    async saveArtist(config: ArtistConfig): Promise<void> {
        await this.localCatalog.saveArtist(config);
    }

    async getLayout(): Promise<LayoutConfig> {
        return this.localCatalog.getLayout();
    }

    async saveLayout(config: LayoutConfig): Promise<void> {
        await this.localCatalog.saveLayout(config);
    }

    async listReleases(): Promise<ReleaseItem[]> {
        return this.localCatalog.listReleases();
    }

    async getReleaseBySlug(slug: string): Promise<ReleaseItem | undefined> {
        return this.localCatalog.getReleaseBySlug(slug);
    }

    async saveRelease(release: ReleaseItem): Promise<void> {
        await this.localCatalog.saveRelease(release);
    }

    async deleteRelease(slug: string): Promise<void> {
        await this.localCatalog.deleteRelease(slug);
    }

    async syncFromCloud(): Promise<CloudCatalogSyncResult> {
        const accessToken = await this.getAccessToken();
        const metaFolderId = await this.findMetadataFolder(accessToken);

        let syncedArtist = false;
        let syncedLayout = false;
        const importedTitles: string[] = [];

        if (metaFolderId) {
            const remoteArtist = await this.readJsonFileIfExists<unknown>(
                accessToken,
                metaFolderId,
                'artist.json'
            );
            if (remoteArtist) {
                await this.localCatalog.saveArtist(ArtistSchema.parse(remoteArtist));
                syncedArtist = true;
            }

            const remoteLayout = await this.readJsonFileIfExists<unknown>(
                accessToken,
                metaFolderId,
                'layout.json'
            );
            if (remoteLayout) {
                await this.localCatalog.saveLayout(LayoutSchema.parse(remoteLayout));
                syncedLayout = true;
            }
        }

        const existingLocal = await this.localCatalog.listReleases();
        const existingBySlug = new Map(existingLocal.map((r) => [r.slug, r]));

        if (metaFolderId) {
            const remoteCatalog = await this.readJsonFileIfExists<unknown[]>(
                accessToken,
                metaFolderId,
                'catalog.json'
            );
            if (Array.isArray(remoteCatalog) && remoteCatalog.length > 0) {
                for (const rawItem of remoteCatalog) {
                    const parsed = ReleaseSchema.parse(rawItem);
                    await this.localCatalog.saveRelease(parsed);
                    existingBySlug.set(parsed.slug, parsed);
                    if (!importedTitles.includes(parsed.title)) {
                        importedTitles.push(parsed.title);
                    }
                }
            }
        }

        const { folders, looseFiles } = await this.mediaStorage.listRemoteFolders();
        const releaseFolders = folders.filter(
            (f) => f.folderName !== METADATA_FOLDER_NAME && (f.audios.length > 0 || Boolean(f.cover))
        );

        const fallbackCover =
            looseFiles.find((f) => f.category === 'cover' || f.category === 'artist')?.publicUrl ||
            '/assets/artist/artist-portrait.webp';

        for (const folder of releaseFolders) {
            const { year, cleanTitle } = parseFolderYearAndTitle(folder.folderName);
            const slug = sanitizeSlug(cleanTitle);
            if (!slug) continue;

            const previous = existingBySlug.get(slug);
            const coverUrl = folder.cover?.publicUrl || previous?.cover || fallbackCover;

            const sortedAudios = [...folder.audios].sort((a, b) =>
                a.name.localeCompare(b.name, undefined, { numeric: true })
            );

            const tracks =
                sortedAudios.length > 0
                    ? await Promise.all(
                        sortedAudios.map(async (audio, idx) => {
                            const duration = await this.detectAudioDurationFromDrive(
                                audio.storageKey,
                                audio.mimeType,
                                previous?.tracks[idx]?.duration
                            );
                            return {
                                number: String(idx + 1).padStart(2, '0'),
                                title: cleanTrackDisplayTitle(audio.name, `${cleanTitle} ${idx + 1}`),
                                duration,
                                previewAudio: audio.publicUrl
                            };
                        })
                    )
                    : previous?.tracks || [
                        {
                            number: '01',
                            title: cleanTitle,
                            duration: '03:00'
                        }
                    ];

            const category =
                previous?.category || (sortedAudios.length > 1 ? 'ALBUM' : 'SINGLE');

            const releaseItem: ReleaseItem = ReleaseSchema.parse({
                id: slug,
                slug,
                title: previous?.title || cleanTitle,
                category,
                status: previous?.status || 'RELEASED',
                releaseDate: previous?.releaseDate || `${year}.01.01 release`,
                era: previous?.era || year,
                cover: coverUrl,
                ...(previous?.description ? { description: previous.description } : {}),
                ...(sortedAudios[0]
                    ? {
                        player: {
                            type: 'native',
                            localPreviewAudio: sortedAudios[0].publicUrl
                        }
                    }
                    : previous?.player
                        ? { player: previous.player }
                        : {}),
                tracks,
                externalLinks: previous?.externalLinks || []
            });

            await this.localCatalog.saveRelease(releaseItem);
            if (!importedTitles.includes(releaseItem.title)) {
                importedTitles.push(releaseItem.title);
            }
        }

        return {
            syncedReleases: importedTitles.length,
            syncedArtist,
            syncedLayout,
            importedTitles
        };
    }

    async pushToCloud(): Promise<void> {
        const accessToken = await this.getAccessToken();
        const metaFolderId = await this.findMetadataFolder(accessToken);

        if (!metaFolderId) {
            throw new Error(
                'Crea la carpeta "_metadata" dentro de tu carpeta raíz en Google Drive con los archivos vacíos artist.json, layout.json y catalog.json.'
            );
        }

        const [artist, layout, releases] = await Promise.all([
            this.localCatalog.getArtist(),
            this.localCatalog.getLayout(),
            this.localCatalog.listReleases()
        ]);

        await Promise.all([
            this.updateExistingJsonInFolder(accessToken, metaFolderId, 'artist.json', artist),
            this.updateExistingJsonInFolder(accessToken, metaFolderId, 'layout.json', layout),
            this.updateExistingJsonInFolder(accessToken, metaFolderId, 'catalog.json', releases)
        ]);
    }
}
