const ALLOWED_PROTOCOLS = new Set(['https:', 'mailto:']);
const ALLOWED_EMBED_HOSTS = new Set([
    'open.spotify.com',
    'www.youtube-nocookie.com',
    'player.vimeo.com'
]);

/**
 * Valida que una URL externa utilice únicamente protocolos seguros (https: o mailto:).
 * Bloquea vectores XSS como javascript:, data: o vbscript:.
 */
export function sanitizeExternalUrl(rawUrl: string): string {
    const trimmed = rawUrl.trim();
    let parsed: URL;

    try {
        parsed = new URL(trimmed);
    } catch {
        throw new Error(`URL malformada rechazada por seguridad: "${rawUrl}"`);
    }

    if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
        throw new Error(`Protocolo no permitido (${parsed.protocol}) en URL: "${rawUrl}"`);
    }

    return parsed.toString();
}

/**
 * Valida que una URL de iframe (reproductor embebido) pertenezca estrictamente
 * a la lista blanca de proveedores aprobados en la Content-Security-Policy.
 */
export function sanitizeEmbedUrl(rawUrl: string): string {
    const safeUrl = sanitizeExternalUrl(rawUrl);
    const parsed = new URL(safeUrl);

    if (parsed.protocol !== 'https:' || !ALLOWED_EMBED_HOSTS.has(parsed.hostname)) {
        throw new Error(`Host de reproductor embebido no autorizado: "${parsed.hostname}"`);
    }

    return parsed.toString();
}

/**
 * Sanitiza identificadores/slugs para prevenir Path Traversal (../)
 * e inyección de caracteres especiales en rutas de archivos.
 */
export function sanitizeSlug(input: string): string {
    const normalized = input
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '') // Elimina diacríticos (ej. Andrómeda -> andromeda)
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/^-+|-+$/g, '');

    if (!normalized || !/^[a-z0-9-]+$/.test(normalized)) {
        throw new Error(`Slug inválido o potencialmente inseguro: "${input}"`);
    }

    return normalized;
}
