import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { jobs } = Bun.YAML.parse(await Bun.file(new URL('../../workflows/ci.yaml', import.meta.url)).text());
type Step = { uses?: string; run?: string; with?: Record<string, string> };

test('only one Rust job writes the shared dependency cache', () => {
    const caches = [jobs.backend, jobs.database, jobs.e2e].map(job =>
        job.steps.find((step: Step) => step.uses?.startsWith('Swatinem/rust-cache@'))?.with);
    expect(caches[0]['shared-key']).toBeTruthy();
    for (const cache of caches) {
        expect(cache['shared-key']).toBe(caches[0]['shared-key']);
        expect(cache.workspaces).toBe('./backend');
    }
    expect(caches.filter(cache => String(cache['save-if']) !== 'false')).toHaveLength(1);
});

test('both images reach the smoke tests and a build failure blocks publication', () => {
    expect(jobs.docker.needs).toBe('images');
    expect(jobs.passed.needs).toContain('docker');
    expect(jobs.images.permissions?.packages).toBeUndefined();
    expect(jobs.images.strategy.matrix.image).toEqual(['backend', 'frontend']);
    const build = jobs.images.steps.find((step: Step) => step.uses?.startsWith('docker/build-push-action@'));
    const upload = jobs.images.steps.find((step: Step) => step.uses?.startsWith('actions/upload-artifact@'));
    const download = jobs.docker.steps.find((step: Step) => step.uses?.startsWith('actions/download-artifact@'));
    expect(build.with['cache-to']).toContain('type=gha,mode=max');
    expect(build.with.outputs).toContain('type=docker');
    expect(upload.with.name).toBe('smoke-${{ matrix.image }}');
    expect(download.with.pattern).toBe('smoke-*');
    const commands = jobs.docker.steps.map((step: Step) => step.run).join('\n');
    for (const image of ['backend', 'frontend']) {
        expect(commands).toContain(`images/${image}.tar`);
        expect(commands).toContain(`trackly-${image}:smoke`);
        const publish = jobs.publish.steps.find((step: { id?: string }) => step.id === image);
        expect(publish.with.platforms).toBe('linux/amd64,linux/arm64');
        expect(publish.with['cache-from']).toContain(`scope=${image}-amd64`);
        if (image === 'backend') expect(publish.with['cache-from']).toContain('scope=backend-arm64');
    }
});

test('the frontend gate type-checks and all browser jobs reuse the Bun cache', async () => {
    const { scripts } = await Bun.file(new URL('../../../frontend/package.json', import.meta.url)).json();
    expect(scripts.prebuild).toContain('vue-tsc');
    const cache = jobs.frontend.steps.find((step: Step) => step.uses?.startsWith('actions/cache@'));
    expect(jobs.frontend.steps.some((step: Step) => step.run === 'bun run build')).toBe(true);
    for (const job of [jobs.e2e, jobs.docker, jobs.publish]) {
        const restore = job.steps.find((step: Step) => step.uses?.startsWith('actions/cache/restore@'));
        expect(restore.with).toEqual(cache.with);
        expect(job.steps.some((step: Step) => step.run?.includes('--only-shell chromium'))).toBe(true);
    }
});

test('all upgrade scenarios start independently and any failure fails CI', () => {
    const command = jobs.docker.steps.find((step: Step) => step.run?.includes('ops/tests/upgrade.sh'))?.run;
    const fixture = mkdtempSync(join(tmpdir(), 'trackly-upgrades-'));
    try {
        mkdirSync(join(fixture, 'ops/tests'), { recursive: true });
        writeFileSync(join(fixture, 'ops/tests/upgrade.sh'), `
            set -eu
            test "$1 $2" = "trackly-backend:smoke trackly-frontend:smoke"
            scenario="\${PROD_FILE:-pg18}-\${SOURCE_REVISION:-old}"
            touch "$scenario"
            for _ in {1..100}; do
                if test -f pg18-old && test -f docker-compose.aarch64.prod.yaml-old &&
                    test -f pg18-74a22a6d6f54a76191e8de4dbb098276c3d0c85b; then
                    test "$scenario" != "$FAIL"
                    exit
                fi
                sleep 0.02
            done
            exit 2
        `);
        for (const fail of ['', 'pg18-old', 'docker-compose.aarch64.prod.yaml-old', 'pg18-74a22a6d6f54a76191e8de4dbb098276c3d0c85b']) {
            const result = Bun.spawnSync(['bash', '-eo', 'pipefail', '-c', command], {
                cwd: fixture, env: { ...process.env, RUNNER_TEMP: fixture, FAIL: fail },
            });
            expect(result.exitCode === 0, fail).toBe(!fail);
        }
    } finally {
        rmSync(fixture, { recursive: true, force: true });
    }
});
