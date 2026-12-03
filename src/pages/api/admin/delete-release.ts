import type { APIRoute } from 'astro';
import { getCatalogRepository } from '../../../core/container';
import { sanitizeSlug } from '../../../security/url-sanitizer';

export const prerender = false;

function isStudioEnabled(): boolean {
    return import.meta.env.STUDIO_MODE === 'true' || process.env.STUDIO_MODE === 'true';
}

export const POST: APIRoute = async ({ request }) => {
    if (!isStudioEnabled()) {
        return new Response(JSON.stringify({ error: 'Acceso denegado: Modo Studio inactivo.' }), {
            status: 403,
            headers: { 'Content-Type': 'application/json' }
        });
    }

    try {
        const body = await request.json();
        const safeSlug = sanitizeSlug(String(body?.slug || ''));
        const catalog = getCatalogRepository();

        await catalog.deleteRelease(safeSlug);

        return new Response(
            JSON.stringify({ ok: true, message: `Lanzamiento "${safeSlug}" eliminado del catálogo.` }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
    } catch (err) {
        return new Response(JSON.stringify({ error: (err as Error).message }), {
            status: 400,
            headers: { 'Content-Type': 'application/json' }
        });
    }
};
