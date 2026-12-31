import { expect, test } from 'bun:test';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('every pull request runs browser smoke tests and the label selects the full suite', async () => {
    const workflow = Bun.YAML.parse(await Bun.file(new URL('../../workflows/ci.yaml', import.meta.url)).text()) as {
        jobs: { e2e: { if?: string; steps: Array<{ name?: string; run?: string }> } };
    };
    expect(workflow.jobs.e2e.if).toContain("github.event_name == 'pull_request'");
    const command = workflow.jobs.e2e.steps.find(step => step.name === 'Run E2E tests')?.run;
    expect(command).toBeDefined();
    const fixture = mkdtempSync(join(tmpdir(), 'trackly-e2e-selection-'));
    try {
        writeFileSync(join(fixture, 'bun'), '#!/bin/sh\nprintf "%s\\n" "$*"\n', { mode: 0o755 });
        const smoke = 'run test:e2e -- e2e/upload-hash-exist.spec.ts e2e/search-escape.spec.ts e2e/tracks-proxy.spec.ts ' +
            'e2e/map-races.spec.ts e2e/track-detail-races.spec.ts';
        for (const [full, expected] of [['false', smoke], ['true', 'run test:e2e']] as const) {
            const result = Bun.spawnSync(['sh', '-c', command!], { cwd: fixture, env: { ...process.env, PATH: `${fixture}:${process.env.PATH}`, E2E_FULL: full } });
            expect(result.exitCode).toBe(0);
            expect(result.stdout.toString().trim()).toBe(expected);
        }
    } finally {
        rmSync(fixture, { recursive: true, force: true });
    }
});

test('the built editor is opened in WebKit before browser smoke tests', async () => {
    const workflow = Bun.YAML.parse(await Bun.file(new URL('../../workflows/ci.yaml', import.meta.url)).text()) as {
        jobs: { e2e: { steps: Array<{ run?: string }> } };
    };
    const commands = workflow.jobs.e2e.steps.map(step => step.run ?? '');
    const browsers = commands.findIndex(cmd => cmd.includes('playwright install') && cmd.includes('webkit'));
    const check = commands.findIndex(cmd => cmd.includes('playwright.design.config.ts') &&
        cmd.includes('--browser webkit') && cmd.includes('editor loads on first'));
    expect(browsers).toBeGreaterThan(-1);
    expect(check).toBeGreaterThan(browsers);
});

test('the CI gate rejects skipped browser tests for pull requests', async () => {
    const workflow = Bun.YAML.parse(await Bun.file(new URL('../../workflows/ci.yaml', import.meta.url)).text()) as {
        jobs: { passed: { steps: Array<{ name?: string; run?: string }> } };
    };
    const command = workflow.jobs.passed.steps.find(step => step.name === 'Require every check this event runs')?.run;
    expect(command).toBeDefined();
    const base = { ...process.env, BACKEND: 'success', DATABASE: 'success', FRONTEND: 'success', DOCKER: 'success', E2E: 'skipped' };
    expect(Bun.spawnSync(['sh', '-c', command!], { env: { ...base, EVENT_NAME: 'pull_request' } }).exitCode).not.toBe(0);
    expect(Bun.spawnSync(['sh', '-c', command!], { env: { ...base, EVENT_NAME: 'release' } }).exitCode).not.toBe(0);
    expect(Bun.spawnSync(['sh', '-c', command!], { env: { ...base, EVENT_NAME: 'push' } }).exitCode).toBe(0);
});

test('adding the full-suite label triggers a new pull request run', async () => {
    const workflow = Bun.YAML.parse(await Bun.file(new URL('../../workflows/ci.yaml', import.meta.url)).text()) as {
        on: { pull_request: { types?: string[] } };
    };
    expect(workflow.on.pull_request.types).toContain('labeled');
    expect(workflow.on.pull_request.types).toContain('synchronize');
});

test('frontend CI verifies proxy workflow wiring', async () => {
    const workflow = Bun.YAML.parse(await Bun.file(new URL('../../workflows/ci.yaml', import.meta.url)).text()) as {
        jobs: { frontend: { steps: Array<{ name?: string; run?: string }> } };
    };
    const command = workflow.jobs.frontend.steps.find(step => step.name === 'Verify CI and release scripts')?.run;
    expect(command).toBe('bun test ../.github/scripts/tests/*.test.ts');
    expect(await Bun.file(new URL('proxy-workflow.test.ts', import.meta.url)).exists()).toBe(true);
});

test('E2E frontend steps produce the build consumed by browser fixtures', async () => {
    const workflow = Bun.YAML.parse(await Bun.file(new URL('../../workflows/ci.yaml', import.meta.url)).text()) as { jobs: { e2e: { steps: Array<{ run?: string; 'working-directory'?: string }> } } };
    const fixture = mkdtempSync(join(tmpdir(), 'trackly-e2e-workflow-'));
    try {
        mkdirSync(join(fixture, 'bin'));
        // Isolate orchestration from package downloads and running app servers.
        // The browser fixture requires the build artifact at test invocation.
        writeFileSync(join(fixture, 'bin/bun'), '#!/bin/sh\ncase "$*" in\n"install --frozen-lockfile") exit 0;;\n"run vite build") mkdir -p dist; echo built > dist/index.html;;\n"run test:e2e"*) test -s dist/index.html || { echo "E2E fixture missing dist/index.html" >&2; exit 1; };;\n*) exit 2;;\nesac\n', { mode: 0o755 });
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
