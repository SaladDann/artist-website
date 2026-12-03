const AUDIO_CACHE_NAME = 'artist-audio-cache-v1';
const inFlightDownloads = new Map<string, Promise<Blob>>();
const blobUrlRegistry = new Map<string, string>();

export interface ResolvedAudioResult {
    url: string;
    fromCache: boolean;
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
    const cleanUrl = rawUrl.trim();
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
        if (!url || !isRemoteHttpUrl(url)) continue;
        const result = await resolvePlayableAudioUrl(url);
        if (onProgress) {
            onProgress(url, result.fromCache);
        }
    }
}
