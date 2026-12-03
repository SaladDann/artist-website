import crypto from 'node:crypto';
import sharp from 'sharp';
import type {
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

interface S3AdapterConfig {
    bucket: string;
    region: string;
    endpoint: string;
    publicBaseUrl: string;
    accessKeyId: string;
    secretAccessKey: string;
}

export class S3CompatibleStorageAdapter implements MediaStoragePort {
    readonly providerName = 's3-compatible-cloud';
    private readonly config: S3AdapterConfig;

    constructor(config?: Partial<S3AdapterConfig>) {
        const bucket = config?.bucket || process.env.CLOUD_BUCKET_NAME;
        const region = config?.region || process.env.CLOUD_REGION || 'auto';
        const endpoint = config?.endpoint || process.env.CLOUD_ENDPOINT;
        const publicBaseUrl = config?.publicBaseUrl || process.env.CLOUD_PUBLIC_BASE_URL;
        const accessKeyId = config?.accessKeyId || process.env.CLOUD_ACCESS_KEY_ID;
        const secretAccessKey = config?.secretAccessKey || process.env.CLOUD_SECRET_ACCESS_KEY;

        if (!bucket || !endpoint || !publicBaseUrl || !accessKeyId || !secretAccessKey) {
            throw new Error(
                'Configuración incompleta para S3CompatibleStorageAdapter. Verifica CLOUD_BUCKET_NAME, CLOUD_ENDPOINT, CLOUD_PUBLIC_BASE_URL, CLOUD_ACCESS_KEY_ID y CLOUD_SECRET_ACCESS_KEY.'
            );
        }

        this.config = {
            bucket,
            region,
            endpoint: endpoint.replace(/\/+$/, ''),
            publicBaseUrl: publicBaseUrl.replace(/\/+$/, ''),
            accessKeyId,
            secretAccessKey
        };
    }

    async listRemoteFolders(): Promise<{
        folders: RemoteReleaseFolder[];
        looseFiles: RemoteMediaItem[];
    }> {
        return { folders: [], looseFiles: [] };
    }

    async listRemoteMedia(): Promise<RemoteMediaItem[]> {
        return [];
    }

    async existsInStorage(): Promise<{ exists: boolean; publicUrl?: string; storageKey?: string }> {
        return { exists: false };
    }

    async downloadMedia(storageKey: string): Promise<Buffer> {
        const cleanKey = storageKey.replace(/^\/+/, '');
        const res = await fetch(`${this.config.publicBaseUrl}/${cleanKey}`);
        if (!res.ok) {
            throw new Error(`No se pudo descargar ${cleanKey} desde el bucket S3.`);
        }
        return Buffer.from(await res.arrayBuffer());
    }

    private signAndPutObject(
        objectKey: string,
        payload: Buffer,
        contentType: string
    ): Promise<Response> {
        const url = new URL(`${this.config.endpoint}/${this.config.bucket}/${objectKey}`);
        const now = new Date();
        const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
        const dateStamp = amzDate.slice(0, 8);
        const payloadHash = crypto.createHash('sha256').update(payload).digest('hex');

        const canonicalHeaders =
            `content-type:${contentType}\n` +
            `host:${url.host}\n` +
            `x-amz-content-sha256:${payloadHash}\n` +
            `x-amz-date:${amzDate}\n`;

        const signedHeaders = 'content-type;host;x-amz-content-sha256;x-amz-date';
        const canonicalRequest = [
            'PUT',
            url.pathname,
            '',
            canonicalHeaders,
            signedHeaders,
            payloadHash
        ].join('\n');

        const credentialScope = `${dateStamp}/${this.config.region}/s3/aws4_request`;
        const stringToSign = [
            'AWS4-HMAC-SHA256',
            amzDate,
            credentialScope,
            crypto.createHash('sha256').update(canonicalRequest).digest('hex')
        ].join('\n');

        const hmac = (key: Buffer | string, data: string) =>
            crypto.createHmac('sha256', key).update(data).digest();

        const kDate = hmac(`AWS4${this.config.secretAccessKey}`, dateStamp);
        const kRegion = hmac(kDate, this.config.region);
        const kService = hmac(kRegion, 's3');
        const kSigning = hmac(kService, 'aws4_request');
        const signature = crypto
            .createHmac('sha256', kSigning)
            .update(stringToSign)
            .digest('hex');

        const authorization =
            `AWS4-HMAC-SHA256 Credential=${this.config.accessKeyId}/${credentialScope}, ` +
            `SignedHeaders=${signedHeaders}, Signature=${signature}`;

        return fetch(url.toString(), {
            method: 'PUT',
            headers: {
                'Content-Type': contentType,
                'x-amz-content-sha256': payloadHash,
                'x-amz-date': amzDate,
                Authorization: authorization
            },
            body: new Uint8Array(payload)
        });
    }

    async uploadMedia(input: UploadMediaInput): Promise<UploadMediaResult> {
        const { buffer, category, slug } = input;
        const safeSlug = sanitizeSlug(slug);

        if (category === 'artist' || category === 'cover') {
            await validateImageBuffer(buffer);
            const subDir = category === 'artist' ? 'assets/artist' : 'assets/covers';
            const size = category === 'artist' ? 800 : 1000;

            const processed = await sharp(buffer)
                .resize(size, size, { fit: 'cover' })
                .webp({ quality: 88 })
                .toBuffer();

            const storageKey = `${subDir}/${safeSlug}.webp`;
            const res = await this.signAndPutObject(storageKey, processed, 'image/webp');

            if (!res.ok) {
                const errText = await res.text();
                throw new Error(`Error subiendo imagen a la nube (${res.status}): ${errText}`);
            }

            return {
                publicUrl: `${this.config.publicBaseUrl}/${storageKey}`,
                storageKey,
                bytes: processed.byteLength,
                mimeType: 'image/webp',
                alreadyExisted: false
            };
        }

        if (category === 'audio') {
            const validated = await validateAudioBuffer(buffer);
            const storageKey = `audio/${safeSlug}.${validated.extension}`;
            const res = await this.signAndPutObject(
                storageKey,
                validated.buffer,
                validated.detectedMime
            );

            if (!res.ok) {
                const errText = await res.text();
                throw new Error(`Error subiendo audio a la nube (${res.status}): ${errText}`);
            }

            return {
                publicUrl: `${this.config.publicBaseUrl}/${storageKey}`,
                storageKey,
                bytes: validated.buffer.byteLength,
                mimeType: validated.detectedMime,
                alreadyExisted: false
            };
        }

        throw new Error(`Categoría multimedia no soportada: ${category}`);
    }
}
