import type { APIRoute } from 'astro';
import { getCatalogRepository } from '../../../core/container';

export const prerender = false;

function isStudioEnabled(): boolean {
    return import.meta.env.STUDIO_MODE === 'true' || process.env.STUDIO_MODE === 'true';
}

export const POST: APIRoute = async () => {
    if (!isStudioEnabled()) {
        return new Response(JSON.stringify({ error: 'Acceso denegado: Modo Studio inactivo.' }), {
            status: 403,
            headers: { 'Content-Type': 'application/json' }
        });
    }

    try {
        const catalog = getCatalogRepository();

        if (!catalog.syncFromCloud) {
            return new Response(
                JSON.stringify({ error: 'El proveedor actual no soporta sincronización en la nube.' }),
                { status: 400, headers: { 'Content-Type': 'application/json' } }
            );
        }

        const result = await catalog.syncFromCloud();

        return new Response(
            JSON.stringify({
                ok: true,
                message: `Catálogo actualizado: ${result.syncedReleases} lanzamiento(s) sincronizados desde Drive.`,
                ...result
            }),
            {
                status: 200,
                headers: { 'Content-Type': 'application/json' }
            }
        );
    } catch (err) {
        console.error('[Sync Drive API Error]:', err);
        return new Response(JSON.stringify({ error: (err as Error).message }), {
            status: 400,
            headers: { 'Content-Type': 'application/json' }
        });
    }
};
