import crypto from 'node:crypto';
import sharp from 'sharp';
import type {
    MediaCategory,
    MediaStoragePort,
    RemoteMediaItem,
    RemoteReleaseFolder,
    UploadMediaInput,
    UploadMediaResult
} from '../ports/storage.port';
import {
    validateImageBuffer,
    validateAudioBuffer
} from '../../security/upload-guard';
import { sanitizeSlug } from '../../security/url-sanitizer';

interface GoogleDriveAdapterConfig {
    clientEmail: string;
    privateKey: string;
    folderId: string;
    apiKey: string;
}

const FOLDER_MIME = 'application/vnd.google-apps.folder';

export class GoogleDriveStorageAdapter implements MediaStoragePort {
    readonly providerName = 'google-drive-api-v3';
    private readonly clientEmail: string;
    private readonly privateKey: string;
    private readonly rootFolderId: string;
    private readonly apiKey: string;

    constructor(config?: Partial<GoogleDriveAdapterConfig>) {
        const clientEmail = config?.clientEmail || process.env.GDRIVE_CLIENT_EMAIL;
        const rawKey = config?.privateKey || process.env.GDRIVE_PRIVATE_KEY;
        const rawFolderId = config?.folderId || process.env.GDRIVE_FOLDER_ID;
        const apiKey = config?.apiKey || process.env.GDRIVE_API_KEY;

        if (!clientEmail || !rawKey || !rawFolderId || !apiKey) {
            throw new Error(
                'Faltan credenciales de Google Drive en .env (GDRIVE_CLIENT_EMAIL, GDRIVE_PRIVATE_KEY, GDRIVE_FOLDER_ID, GDRIVE_API_KEY).'
            );
        }

        this.clientEmail = clientEmail.trim();
        this.privateKey = rawKey.replace(/\\n/g, '\n');
        const extractedId = rawFolderId.replace(/^.*\/folders\//, '').split(/[/?#]/)[0] ?? '';
        this.rootFolderId = extractedId.trim();
        this.apiKey = apiKey.trim();

        if (!this.rootFolderId) {
            throw new Error('GDRIVE_FOLDER_ID inválido.');
        }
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
            const errText = await tokenRes.text();
            throw new Error(`Error OAuth2 Drive: ${errText}`);
        }

        const tokenData = (await tokenRes.json()) as { access_token: string };
        return tokenData.access_token;
    }

    private mapDriveFileToMedia(
        file: { id: string; name: string; mimeType: string; size?: string },
        folderId?: string,
        folderName?: string
    ): RemoteMediaItem {
        const isAudio =
            file.mimeType.startsWith('audio/') ||
            /\.(wav|mp3|flac|ogg|m4a)$/i.test(file.name);

        const category: MediaCategory = isAudio
            ? 'audio'
            : file.name.startsWith('artist-')
                ? 'artist'
                : 'cover';

        const publicUrl = isAudio
            ? `https://www.googleapis.com/drive/v3/files/${file.id}?alt=media&key=${this.apiKey}`
            : `https://lh3.googleusercontent.com/d/${file.id}=s1000`;

        return {
            storageKey: file.id,
            name: file.name,
            category,
            mimeType: file.mimeType,
            sizeBytes: Number(file.size || 0),
            publicUrl,
            folderId,
            folderName
        };
    }

    private async ensurePublicPermission(accessToken: string, fileId: string): Promise<void> {
        await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}/permissions`, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ role: 'reader', type: 'anyone' })
        });
    }

    private async getOrCreateReleaseFolder(
        accessToken: string,
        folderName: string
    ): Promise<string> {
        const cleanName = folderName.trim();
        if (!cleanName) return this.rootFolderId;

        const query = encodeURIComponent(
            `name = '${cleanName.replace(/'/g, "\\'")}' and mimeType = '${FOLDER_MIME}' and '${this.rootFolderId}' in parents and trashed = false`
        );

        const searchRes = await fetch(
            `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name)&pageSize=1`,
            { headers: { Authorization: `Bearer ${accessToken}` } }
        );

        if (searchRes.ok) {
            const found = (await searchRes.json()) as { files?: Array<{ id: string }> };
            const firstFolder = found.files?.[0];
            if (firstFolder?.id) {
                return firstFolder.id;
            }
        }

        const createRes = await fetch('https://www.googleapis.com/drive/v3/files?fields=id', {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                name: cleanName,
                mimeType: FOLDER_MIME,
                parents: [this.rootFolderId]
            })
        });

        if (!createRes.ok) {
            const errText = await createRes.text();
            throw new Error(`No se pudo crear carpeta "${cleanName}" en Drive: ${errText}`);
        }

        const { id } = (await createRes.json()) as { id: string };
        return id;
    }

    private async uploadMultipartToDrive(
        accessToken: string,
        parentFolderId: string,
        fileName: string,
        mimeType: string,
        fileBuffer: Buffer
    ): Promise<string> {
        const boundary = `yoman_drive_boundary_${Date.now()}`;
        const metadata = JSON.stringify({
            name: fileName,
            parents: [parentFolderId]
        });

        const preamble = Buffer.from(
            `--${boundary}\r\n` +
            `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
            `${metadata}\r\n` +
            `--${boundary}\r\n` +
            `Content-Type: ${mimeType}\r\n\r\n`,
            'utf-8'
        );
        const closing = Buffer.from(`\r\n--${boundary}--`, 'utf-8');
        const multipartBody = Buffer.concat([preamble, fileBuffer, closing]);

        const uploadRes = await fetch(
            'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id',
            {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${accessToken}`,
                    'Content-Type': `multipart/related; boundary=${boundary}`,
                    'Content-Length': String(multipartBody.byteLength)
                },
                body: new Uint8Array(multipartBody)
            }
        );

        if (!uploadRes.ok) {
            const errText = await uploadRes.text();
            throw new Error(`Error subiendo a Drive: ${errText}`);
        }

        const { id } = (await uploadRes.json()) as { id: string };
        await this.ensurePublicPermission(accessToken, id);
        return id;
    }

    async listRemoteFolders(): Promise<{
        folders: RemoteReleaseFolder[];
        looseFiles: RemoteMediaItem[];
    }> {
        const accessToken = await this.getAccessToken();
        const rootQuery = encodeURIComponent(
            `'${this.rootFolderId}' in parents and trashed = false`
        );

        const rootRes = await fetch(
            `https://www.googleapis.com/drive/v3/files?q=${rootQuery}&fields=files(id,name,mimeType,size)&orderBy=name&pageSize=200`,
            { headers: { Authorization: `Bearer ${accessToken}` } }
        );

        if (!rootRes.ok) {
            const errText = await rootRes.text();
            throw new Error(`No se pudo leer Drive: ${errText}`);
        }

        const rootData = (await rootRes.json()) as {
            files?: Array<{ id: string; name: string; mimeType: string; size?: string }>;
        };

        const entries = rootData.files ?? [];
        const folderEntries = entries.filter((f) => f.mimeType === FOLDER_MIME);
        const looseEntries = entries.filter((f) => f.mimeType !== FOLDER_MIME);

        const folders: RemoteReleaseFolder[] = await Promise.all(
            folderEntries.map(async (folder) => {
                const subQuery = encodeURIComponent(
                    `'${folder.id}' in parents and trashed = false and mimeType != '${FOLDER_MIME}'`
                );
                const subRes = await fetch(
                    `https://www.googleapis.com/drive/v3/files?q=${subQuery}&fields=files(id,name,mimeType,size)&orderBy=name&pageSize=100`,
                    { headers: { Authorization: `Bearer ${accessToken}` } }
                );

                const subData = subRes.ok
                    ? ((await subRes.json()) as {
                        files?: Array<{ id: string; name: string; mimeType: string; size?: string }>;
                    })
                    : { files: [] };

                const mapped = (subData.files ?? []).map((item) =>
                    this.mapDriveFileToMedia(item, folder.id, folder.name)
                );

                const cover = mapped.find((m) => m.category === 'cover' || m.category === 'artist');
                const audios = mapped.filter((m) => m.category === 'audio');

                return {
                    folderId: folder.id,
                    folderName: folder.name,
                    cover,
                    audios
                };
            })
        );

        const looseFiles = looseEntries.map((item) => this.mapDriveFileToMedia(item));
        return { folders, looseFiles };
    }

    async listRemoteMedia(): Promise<RemoteMediaItem[]> {
        const { folders, looseFiles } = await this.listRemoteFolders();
        const nested = folders.flatMap((f) => [
            ...(f.cover ? [f.cover] : []),
            ...f.audios
        ]);
        return [...nested, ...looseFiles];
    }

    async existsInStorage(
        fileName: string,
        parentFolderId?: string
    ): Promise<{ exists: boolean; publicUrl?: string; storageKey?: string }> {
        const accessToken = await this.getAccessToken();
        const targetParent = parentFolderId || this.rootFolderId;
        const query = encodeURIComponent(
            `name = '${fileName.replace(/'/g, "\\'")}' and '${targetParent}' in parents and trashed = false`
        );

        const res = await fetch(
            `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name,mimeType)&pageSize=1`,
            { headers: { Authorization: `Bearer ${accessToken}` } }
        );

        if (!res.ok) return { exists: false };

        const data = (await res.json()) as {
            files?: Array<{ id: string; name: string; mimeType: string }>;
        };
        const existing = data.files?.[0];
        if (!existing) return { exists: false };

        const mapped = this.mapDriveFileToMedia(existing);
        return {
            exists: true,
            storageKey: existing.id,
            publicUrl: mapped.publicUrl
        };
    }

    async downloadMedia(fileId: string): Promise<Buffer> {
        const accessToken = await this.getAccessToken();
        const res = await fetch(
            `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
            { headers: { Authorization: `Bearer ${accessToken}` } }
        );

        if (!res.ok) {
            throw new Error(`Error descargando archivo (${fileId}) desde Drive.`);
        }

        return Buffer.from(await res.arrayBuffer());
    }

    async uploadMedia(input: UploadMediaInput): Promise<UploadMediaResult> {
        const { buffer, category, slug, folderName, skipIfExists = true } = input;
        const safeSlug = sanitizeSlug(slug);
        const accessToken = await this.getAccessToken();

        const targetFolderId =
            folderName && category !== 'artist'
                ? await this.getOrCreateReleaseFolder(accessToken, folderName)
                : this.rootFolderId;

        if (category === 'artist' || category === 'cover') {
            await validateImageBuffer(buffer);
            const size = category === 'artist' ? 800 : 1000;
            const fileName = `${category}-${safeSlug}.webp`;

            if (skipIfExists) {
                const existing = await this.existsInStorage(fileName, targetFolderId);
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

            const processedBuffer = await sharp(buffer)
                .resize(size, size, { fit: 'cover' })
                .webp({ quality: 88 })
                .toBuffer();

            const fileId = await this.uploadMultipartToDrive(
                accessToken,
                targetFolderId,
                fileName,
                'image/webp',
                processedBuffer
            );

            return {
                publicUrl: `https://lh3.googleusercontent.com/d/${fileId}=s${size}`,
                storageKey: fileId,
                bytes: processedBuffer.byteLength,
                mimeType: 'image/webp',
                alreadyExisted: false
            };
        }

        if (category === 'audio') {
            const validated = await validateAudioBuffer(buffer);
            const fileName = `audio-${safeSlug}.${validated.extension}`;

            if (skipIfExists) {
                const existing = await this.existsInStorage(fileName, targetFolderId);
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

            const fileId = await this.uploadMultipartToDrive(
                accessToken,
                targetFolderId,
                fileName,
                validated.detectedMime,
                validated.buffer
            );

            return {
                publicUrl: `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media&key=${this.apiKey}`,
                storageKey: fileId,
                bytes: validated.buffer.byteLength,
                mimeType: validated.detectedMime,
                alreadyExisted: false
            };
        }

        throw new Error(`Categoría no soportada: ${category}`);
    }
}
