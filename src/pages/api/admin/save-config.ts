import type { APIRoute } from 'astro';
import { getCatalogRepository } from '../../../core/container';
import {
    ArtistSchema,
    LayoutSchema,
    ReleaseSchema
} from '../../../security/schemas';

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
        const { entity, payload, backupToCloud } = body as {
            entity: 'artist' | 'layout' | 'release';
            payload: unknown;
            backupToCloud?: boolean;
        };

        const catalog = getCatalogRepository();

        if (entity === 'artist') {
            const validated = ArtistSchema.parse(payload);
            await catalog.saveArtist(validated);
            if (backupToCloud && catalog.pushToCloud) {
                await catalog.pushToCloud();
            }
            return new Response(
                JSON.stringify({
                    ok: true,
                    message: backupToCloud
                        ? 'Perfil guardado en local y respaldado en Drive (_metadata).'
                        : 'Perfil guardado en content/artist.json.'
                }),
                { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
        }

        if (entity === 'layout') {
            const validated = LayoutSchema.parse(payload);
            await catalog.saveLayout(validated);
            if (backupToCloud && catalog.pushToCloud) {
                await catalog.pushToCloud();
            }
            return new Response(
                JSON.stringify({
                    ok: true,
                    message: backupToCloud
                        ? 'Layout guardado en local y respaldado en Drive (_metadata).'
                        : 'Layout guardado en content/layout.json.'
                }),
                { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
        }

        if (entity === 'release') {
            const validated = ReleaseSchema.parse(payload);
            await catalog.saveRelease(validated);
            if (backupToCloud && catalog.pushToCloud) {
                await catalog.pushToCloud();
            }
            return new Response(
                JSON.stringify({
                    ok: true,
                    message: backupToCloud
                        ? `"${validated.title}" guardado en local y respaldado en Drive (_metadata).`
                        : `"${validated.title}" guardado en local (content/releases/).`
                }),
                { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
        }

        return new Response(JSON.stringify({ error: 'Entidad desconocida.' }), {
            status: 400,
            headers: { 'Content-Type': 'application/json' }
        });
    } catch (err) {
        console.error('[Save Config API Error]:', err);
        return new Response(JSON.stringify({ error: (err as Error).message }), {
            status: 400,
            headers: { 'Content-Type': 'application/json' }
        });
    }
};
