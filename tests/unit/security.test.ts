import { describe, it, expect } from 'vitest';
import {
    sanitizeExternalUrl,
    sanitizeSlug,
    sanitizeEmbedUrl
} from '../../src/security/url-sanitizer';
import {
    ArtistSchema,
    LayoutSchema,
    ReleaseSchema
} from '../../src/security/schemas';

describe('Seguridad de URLs y Prevención XSS', () => {
    it('bloquea protocolos peligrosos como javascript:, data: y vbscript:', () => {
        expect(() => sanitizeExternalUrl('javascript:alert(1)')).toThrow();
        expect(() => sanitizeExternalUrl('data:text/html,<script>alert(1)</script>')).toThrow();
        expect(() => sanitizeExternalUrl('vbscript:msgbox(1)')).toThrow();
    });

    it('permite URLs válidas https y mailto', () => {
        expect(sanitizeExternalUrl('https://open.spotify.com/artist/123')).toBe(
            'https://open.spotify.com/artist/123'
        );
        expect(sanitizeExternalUrl('mailto:contacto@artista.com')).toBe(
            'mailto:contacto@artista.com'
        );
    });

    it('valida dominios permitidos para embeds de reproductores', () => {
        expect(
            sanitizeEmbedUrl('https://open.spotify.com/embed/album/123')
        ).toBe('https://open.spotify.com/embed/album/123');
        expect(() =>
            sanitizeEmbedUrl('https://sitio-malicioso.example.com/embed')
        ).toThrow();
    });
});

describe('Prevención de Path Traversal en Slugs', () => {
    it('neutraliza secuencias de escape de directorio y rechaza slugs vacíos', () => {
        expect(sanitizeSlug('../etc/passwd')).toBe('etc-passwd');
        expect(sanitizeSlug('album/../../secret')).toBe('album-secret');
        expect(sanitizeSlug('Mayusculas_Invalidas')).toBe('mayusculas-invalidas');
        expect(() => sanitizeSlug('../../..')).toThrow();
    });

    it('acepta slugs limpios en formato kebab-case', () => {
        expect(sanitizeSlug('mi-primer-album-2026')).toBe('mi-primer-album-2026');
    });
});

describe('Validación de Esquemas de Contenido (Zod)', () => {
    it('valida la estructura mínima de ArtistSchema, LayoutSchema y ReleaseSchema', () => {
        const artist = ArtistSchema.parse({
            artistName: 'Artista Demo',
            tagline: 'Indie / Spoken Word',
            location: 'Quito',
            shortBio: 'Biografía corta.',
            fullBiography: [
                'Primer párrafo de biografía oficial.',
                'Segundo párrafo de trayectoria.'
            ],
            visualIdentity: {
                accentColorLight: '#10b981',
                accentColorDark: '#34d399',
                heroPhoto: '/assets/artist/portrait.webp',
                heroPhotoAlt: 'Retrato oficial del artista',
                logoSvg: '/assets/brand/logo.svg',
                footerWaveSvg: '/assets/brand/wave.svg'
            },
            socials: [
                {
                    platform: 'spotify',
                    label: 'Spotify',
                    url: 'https://open.spotify.com'
                }
            ]
        });
        expect(artist.artistName).toBe('Artista Demo');

        const layout = LayoutSchema.parse({
            themeDefault: 'system',
            heroLayout: 'split',
            gridColumns: 3,
            showFeaturedRelease: true,
            showWaveform: true,
            showFooterWave: true
        });
        expect(layout.themeDefault).toBe('system');

        const release = ReleaseSchema.parse({
            id: 'single-01',
            slug: 'single-01',
            title: 'Single 01',
            category: 'SINGLE',
            status: 'RELEASED',
            releaseDate: '2026.12.03 release',
            era: '2026',
            cover: 'https://lh3.googleusercontent.com/d/demo=s1000',
            tracks: [{ number: '01', title: 'Single 01', duration: '03:15' }],
            externalLinks: []
        });
        expect(release.slug).toBe('single-01');
    });
});
