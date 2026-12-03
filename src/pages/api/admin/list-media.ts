import type { APIRoute } from 'astro';
import { getMediaStorage } from '../../../core/container';

export const prerender = false;

function isStudioEnabled(): boolean {
    return import.meta.env.STUDIO_MODE === 'true' || process.env.STUDIO_MODE === 'true';
}

export const GET: APIRoute = async () => {
    if (!isStudioEnabled()) {
        return new Response(JSON.stringify({ error: 'Acceso denegado: Modo Studio inactivo.' }), {
            status: 403,
            headers: { 'Content-Type': 'application/json' }
        });
    }

    try {
        const storage = getMediaStorage();
        const { folders, looseFiles } = await storage.listRemoteFolders();

        return new Response(
            JSON.stringify({
                ok: true,
                provider: storage.providerName,
                folders,
                looseFiles
            }),
            {
                status: 200,
                headers: { 'Content-Type': 'application/json' }
            }
        );
    } catch (err) {
        console.error('[List Media API Error]:', err);
        return new Response(JSON.stringify({ error: (err as Error).message }), {
            status: 400,
            headers: { 'Content-Type': 'application/json' }
        });
    }
};
