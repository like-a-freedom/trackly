import { expect, test } from 'bun:test';

const workflow = Bun.YAML.parse(await Bun.file(new URL('../../workflows/ci.yaml', import.meta.url)).text());
const notes = '## Breaking changes\nProxy path changed\n## Migration\nRemove rewrite\n## Rollback\nRestore snapshot\n## Verification\nRun smoke tests';
function validate(tag: string, body: string) {
    return Bun.spawnSync(['python3', new URL('../validate-release.py', import.meta.url).pathname], {
        stdin: Buffer.from(JSON.stringify({release: {tag_name: tag, body}})),
    }).exitCode;
}

test('require stable tags and populated migration notes', () => {
    expect(validate('v2.0.0', notes)).toBe(0);
    expect(validate('latest', notes)).not.toBe(0);
    expect(validate('v2.0.0', notes.replace('Remove rewrite', '  '))).not.toBe(0);
    expect(validate('v2.0.0', notes.replace('## Rollback', '## More'))).not.toBe(0);
});

test('only stable releases can publish after CI and smoke checks', () => {
    expect(workflow.on.release.types).toEqual(['published']);
    expect(workflow.jobs.publish.needs).toBe('passed');
    expect(workflow.jobs.publish.if).toBe("github.event_name == 'release' && !github.event.release.prerelease");
    expect(JSON.stringify(workflow.jobs.docker)).toContain('tests/frontend-api.sh');
    expect(JSON.stringify(workflow.jobs.docker)).not.toContain('packages');
    const steps = JSON.stringify(workflow.jobs.publish.steps);
    expect(steps).not.toContain('latest');
    expect(steps.indexOf('validate-release.py')).toBeGreaterThan(-1);
    expect(steps.indexOf('validate-release.py')).toBeLessThan(steps.indexOf('docker/login-action'));
    expect(steps).toContain('push-by-digest=true');
});
