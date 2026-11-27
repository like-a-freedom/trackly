import { expect, test } from 'bun:test';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('E2E frontend steps produce the build consumed by browser fixtures', async () => {
    const workflow = Bun.YAML.parse(await Bun.file(new URL('../../workflows/ci.yaml', import.meta.url)).text()) as { jobs: { e2e: { steps: Array<{ run?: string; 'working-directory'?: string }> } } };
    const fixture = mkdtempSync(join(tmpdir(), 'trackly-e2e-workflow-'));
    try {
        mkdirSync(join(fixture, 'bin'));
        // Isolate orchestration from package downloads and running app servers.
        // The browser fixture requires the build artifact at test invocation.
        writeFileSync(join(fixture, 'bin/bun'), '#!/bin/sh\ncase "$*" in\n"install --frozen-lockfile") exit 0;;\n"run build") mkdir -p dist; echo built > dist/index.html;;\n"run test:e2e") test -s dist/index.html || { echo "E2E fixture missing dist/index.html" >&2; exit 1; };;\n*) exit 2;;\nesac\n', { mode: 0o755 });
        writeFileSync(join(fixture, 'bin/bunx'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
        const steps = workflow.jobs.e2e.steps.filter(step => step['working-directory'] === './frontend' && step.run);
        expect(steps.length).toBeGreaterThan(0);
        for (const step of steps) {
            const result = Bun.spawnSync(['sh', '-c', step.run!], { cwd: fixture, env: { ...process.env, PATH: `${fixture}/bin:${process.env.PATH}` } });
            expect(result.exitCode, `${step.run}: ${result.stderr.toString()}`).toBe(0);
        }
    } finally {
        rmSync(fixture, { recursive: true, force: true });
    }
});


test('E2E backend receives the gap threshold required by segmented fixtures', async () => {
    const workflow = Bun.YAML.parse(await Bun.file(new URL('../../workflows/ci.yaml', import.meta.url)).text()) as { jobs: { e2e: { steps: Array<{ name?: string; env?: Record<string, string> }> } } };
    const backend = workflow.jobs.e2e.steps.find(step => step.name === 'Start backend and wait for readiness');
    const result = Bun.spawnSync(['sh', '-c', 'test "$TRACK_MAX_GAP_METERS" = 500'], { env: { ...process.env, ...backend?.env } });
    expect(result.exitCode).toBe(0);
});

test('E2E backend enables auth with isolated fixture configuration', async () => {
    const workflow = Bun.YAML.parse(await Bun.file(new URL('../../workflows/ci.yaml', import.meta.url)).text()) as { jobs: { e2e: { steps: Array<{ name?: string; env?: Record<string, string> }> } } };
    const backend = workflow.jobs.e2e.steps.find(step => step.name === 'Start backend and wait for readiness');
    const result = Bun.spawnSync(['sh', '-c', 'test -n "$GOOGLE_CLIENT_ID" && test -n "$GOOGLE_CLIENT_SECRET" && test -n "$GOOGLE_REDIRECT_URI" && test "${#JWT_SECRET}" -ge 32'], { env: { ...process.env, ...backend?.env } });
    expect(result.exitCode).toBe(0);
});
