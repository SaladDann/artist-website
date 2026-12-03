import { defineConfig } from 'astro/config';
import icon from "astro-icon";


const isStudioMode = process.env.STUDIO_MODE === 'true';

export default defineConfig({
    integrations: [icon()],
    output: 'static',
    server: {
        port: 4321,
        host: isStudioMode ? '127.0.0.1' : 'localhost'
    },
    // Reemplaza por tu usuario y nombre de repo al publicar en GitHub Pages:
    // site: 'https://SaladDann.github.io',
    // base: '/artist-website',
    security: {
        checkOrigin: true
    },
});
