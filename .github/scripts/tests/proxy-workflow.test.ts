import { expect, test } from 'bun:test';
import { existsSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('Docker CI runs both proxy boundary regressions and rejects either failure', async () => {
    const workflow = Bun.YAML.parse(await Bun.file(new URL('../../workflows/ci.yaml', import.meta.url)).text()) as {
        jobs: { docker: { steps: Array<{ name?: string; run?: string }> } };
    };
    const command = workflow.jobs.docker.steps.find(step => step.name === 'Verify reverse proxy routing')?.run;
    expect(command).toBeDefined();
    const fixture = mkdtempSync(join(tmpdir(), 'trackly-proxy-ci-'));
    const required = ['compose-proxy-trust.test.sh', 'proxy-headers.test.sh'];
    try {
        mkdirSync(join(fixture, '.github/scripts/tests'), { recursive: true });
        mkdirSync(join(fixture, 'frontend/tests'), { recursive: true });
        writeFileSync(join(fixture, 'frontend/tests/caddy-routing.test.sh'), 'exit 0\n');
        writeFileSync(join(fixture, '.github/scripts/tests/compose-auth.test.sh'), 'exit 0\n');
        for (const script of required) {
            writeFileSync(join(fixture, '.github/scripts/tests', script), `printf '%s\\n' '${script}' >> calls\ntest "$FAIL_SCRIPT" != '${script}'\n`);
        }
        const result = Bun.spawnSync(['bash', '-e', '-c', command!], { cwd: fixture, env: { ...process.env, FAIL_SCRIPT: '' } });
        expect(result.exitCode).toBe(0);
        const calls = existsSync(join(fixture, 'calls')) ? readFileSync(join(fixture, 'calls'), 'utf8').trim().split('\n') : [];
        expect(calls).toEqual(required);
        for (const script of required) {
            const failed = Bun.spawnSync(['bash', '-e', '-c', command!], { cwd: fixture, env: { ...process.env, FAIL_SCRIPT: script } });
            expect(failed.exitCode, script).not.toBe(0);
        }
    } finally {
        rmSync(fixture, { recursive: true, force: true });
    }
});
