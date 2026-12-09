import { test, expect } from '@playwright/test';

// The public landing page (qissah.id in production). Proves the app boots and
// serves, that the Qissah page is the one at "/", that its one action opens a
// WhatsApp chat, and that existing customers still have a path into the app.
test.describe('Landing page', () => {
    test('renders the Qissah brand and hero, with no uncaught errors', async ({ page }) => {
        const pageErrors: Error[] = [];
        page.on('pageerror', (err) => pageErrors.push(err));

        await page.goto('/');

        // Brand wordmark in the header.
        await expect(page.getByRole('banner').getByRole('link', { name: 'Qissah' })).toBeVisible();

        // Hero headline: the single h1 carries the promise.
        const h1 = page.getByRole('heading', { level: 1 });
        await expect(h1).toContainText('satu chat');

        // Footer: the legal entity behind the service.
        await expect(page.locator('footer')).toContainText('PT Sailendra Dua Sejahtera');

        expect(pageErrors, 'no uncaught page errors').toEqual([]);
    });

    test('the primary CTA opens a WhatsApp chat with the team', async ({ page }) => {
        await page.goto('/');

        const cta = page.getByRole('link', { name: 'Chat tim Qissah di WhatsApp' }).first();
        await expect(cta).toHaveAttribute('href', /^https:\/\/wa\.me\/\d+\?text=/);
    });

    test('"Masuk" leads existing customers to the login page', async ({ page }) => {
        await page.goto('/');

        await page.getByRole('banner').getByRole('link', { name: 'Masuk' }).click();

        await expect(page).toHaveURL(/\/login$/);
        await expect(page.getByRole('button', { name: 'Masuk' })).toBeVisible();
    });

    // The landing page is public and is not the installable app: it must be
    // indexable and must not advertise the dashboard's PWA manifest. These
    // depend on how Next merges page metadata over the root layout's, so they
    // guard against a framework upgrade changing that.
    test('is indexable and does not link the app manifest', async ({ page }) => {
        await page.goto('/');

        await expect(page.locator('link[rel="manifest"]')).toHaveCount(0);
        await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /^index/);
        await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://qissah.id');
    });

    test('the login page stays out of search engines', async ({ page }) => {
        await page.goto('/login');

        await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    });
});
