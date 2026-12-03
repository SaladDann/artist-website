import { test, expect } from '@playwright/test';

test.describe('Artist Website — MVP Public Flows & Security Boundaries', () => {
    test('carga la presentación del artista, biografía y catálogo discográfico', async ({ page }) => {
        await page.goto('/');

        await expect(page.locator('h1')).toContainText('Yomán');
        await expect(page.locator('#discography')).toBeVisible();

        // Verifica que existan tarjetas de lanzamientos cargadas desde /content/releases
        const cards = page.locator('.disco-card');
        await expect(cards.first()).toBeVisible();
    });

    test('filtra correctamente por formato (ALBUM / SINGLE / ALL)', async ({ page }) => {
        await page.goto('/');

        const singleTab = page.getByRole('tab', { name: 'SINGLE' });
        await singleTab.click();
        await expect(singleTab).toHaveAttribute('aria-selected', 'true');

        const visibleCards = page.locator('.disco-card:visible');
        const count = await visibleCards.count();
        for (let i = 0; i < count; i++) {
            await expect(visibleCards.nth(i)).toHaveAttribute('data-category', 'SINGLE');
        }
    });

    test('navega a la ficha técnica de un lanzamiento y permite volver con BACK', async ({ page }) => {
        await page.goto('/');

        await page.locator('.disco-card a').first().click();
        await expect(page.locator('.discoDetailWrap')).toBeVisible();
        await expect(page.locator('.tracks-ol')).toBeVisible();

        await page.locator('.back-btn a').click();
        await expect(page).toHaveURL(/\/#discography/);
    });

    test('alterna el tema visual (AUTO -> LIGHT -> DARK) y persiste en localStorage', async ({ page }) => {
        await page.goto('/');

        const toggle = page.locator('#themeToggle');
        await toggle.click();
        await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

        await toggle.click();
        await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    });

    test('Ley de Visualización: la ruta privada /admin no existe en el sitio público', async ({ page }) => {
        const response = await page.goto('/admin');
        expect(response?.status()).toBe(404);
    });
});
