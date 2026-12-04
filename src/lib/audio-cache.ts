const AUDIO_CACHE_NAME = 'artist-audio-cache-v1';
const inFlightDownloads = new Map<string, Promise<Blob>>();
const blobUrlRegistry = new Map<string, string>();

export interface ResolvedAudioResult {
    url: string;
    fromCache: boolean;
}

function normalizeAudioSourceUrl(rawUrl: string): string {
    const trimmed = rawUrl.trim();
    if (!trimmed) return '';

    const match = trimmed.match(/^gdrive:\/\/audio\/([a-zA-Z0-9_-]+)$/);
    if (match?.[1]) {
        const fileId = match[1];
        const apiKey = (import.meta.env.PUBLIC_GDRIVE_API_KEY || '').trim();
        return apiKey
            ? `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media&key=${encodeURIComponent(apiKey)}`
            : `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`;
    }

    return trimmed;
}

function isRemoteHttpUrl(url: string): boolean {
    return /^https?:\/\//i.test(url.trim());
}

async function fetchAndCacheBlob(url: string): Promise<Blob> {
    const existingFlight = inFlightDownloads.get(url);
    if (existingFlight) {
        return existingFlight;
    }

    const downloadPromise = (async () => {
        try {
            const response = await fetch(url, { mode: 'cors', credentials: 'omit' });
            if (!response.ok) {
                throw new Error(`HTTP ${response.status}`);
            }

            const cloned = response.clone();
            const blob = await response.blob();

            if ('caches' in window) {
                try {
                    const cache = await caches.open(AUDIO_CACHE_NAME);
                    await cache.put(url, cloned);
                } catch {
                    // Si el navegador restringe cuota de Cache API, sigue usando blob en memoria
                }
            }

            return blob;
        } finally {
            inFlightDownloads.delete(url);
        }
    })();

    inFlightDownloads.set(url, downloadPromise);
    return downloadPromise;
}

export async function resolvePlayableAudioUrl(
    rawUrl: string
): Promise<ResolvedAudioResult> {
    const cleanUrl = normalizeAudioSourceUrl(rawUrl);
    if (!cleanUrl || !isRemoteHttpUrl(cleanUrl)) {
        return { url: cleanUrl, fromCache: true };
    }

    // 1. Si ya existe un ObjectURL activo en esta sesión, devolverlo al instante (0 ms)
    const existingObjectUrl = blobUrlRegistry.get(cleanUrl);
    if (existingObjectUrl) {
        return { url: existingObjectUrl, fromCache: true };
    }

    // 2. Buscar en Cache API persistente del navegador (disco local, sin red)
    if ('caches' in window) {
        try {
            const cache = await caches.open(AUDIO_CACHE_NAME);
            const cachedResponse = await cache.match(cleanUrl);
            if (cachedResponse) {
                const cachedBlob = await cachedResponse.blob();
                if (cachedBlob.size > 0) {
                    const objectUrl = URL.createObjectURL(cachedBlob);
                    blobUrlRegistry.set(cleanUrl, objectUrl);
                    return { url: objectUrl, fromCache: true };
                }
            }
        } catch {
            // Continuar con descarga si Cache API no está disponible
        }
    }

    // 3. Primera y única descarga desde Google Drive -> se guarda en caché para siempre
    try {
        const freshBlob = await fetchAndCacheBlob(cleanUrl);
        const objectUrl = URL.createObjectURL(freshBlob);
        blobUrlRegistry.set(cleanUrl, objectUrl);
        return { url: objectUrl, fromCache: false };
    } catch {
        return { url: cleanUrl, fromCache: false };
    }
}

export async function warmAudioCacheInBackground(
    urls: string[],
    onProgress?: (url: string, fromCache: boolean) => void
): Promise<void> {
    for (const url of urls) {
        const cleanUrl = normalizeAudioSourceUrl(url);
        if (!cleanUrl || !isRemoteHttpUrl(cleanUrl)) continue;
        const result = await resolvePlayableAudioUrl(cleanUrl);
        if (onProgress) {
            onProgress(cleanUrl, result.fromCache);
        }
    }
}
