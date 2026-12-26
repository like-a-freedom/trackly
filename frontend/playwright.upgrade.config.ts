import { defineConfig } from '@playwright/test';

if (!process.env.TRACKLY_UPGRADE_URL) throw new Error('TRACKLY_UPGRADE_URL must point to an isolated Docker frontend');
export default defineConfig({
    testDir: 'e2e',
    testMatch: ['upgrade-production.spec.ts'],
    workers: 1,
    timeout: 60000,
    use: { baseURL: process.env.TRACKLY_UPGRADE_URL, headless: true, trace: 'retain-on-failure' },
});
