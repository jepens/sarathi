import { test, expect } from '@playwright/test';

// An address the app does not know gets the Qissah 404 page (app/not-found.tsx)
// with a real 404 status, not the framework's default page and not a redirect.
test.describe('Halaman tidak ditemukan', () => {
    test('alamat yang tidak dikenal memberi 404 bermerek Qissah', async ({ page }) => {
        const response = await page.goto('/alamat-yang-tidak-ada');
        expect(response?.status()).toBe(404);

        await expect(page).toHaveTitle('Halaman tidak ditemukan · Qissah');
        await expect(page.getByRole('heading', { level: 1, name: 'Halaman tidak ditemukan' })).toBeVisible();
        await expect(page.getByRole('link', { name: 'Ke Beranda' })).toHaveAttribute('href', '/dashboard');
    });

    // The offline page is a static file the service worker caches at install.
    test('halaman offline tersaji dengan judul Qissah', async ({ page }) => {
        const response = await page.goto('/offline.html');
        expect(response?.status()).toBe(200);
        await expect(page).toHaveTitle('Tidak ada koneksi · Qissah');
        await expect(page.getByRole('button', { name: 'Coba lagi' })).toBeVisible();
    });
});
