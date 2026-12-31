import { expect, test } from 'bun:test';

const workflow = Bun.YAML.parse(await Bun.file(new URL('../../workflows/ci.yaml', import.meta.url)).text());
const notes = 'Upgrade from: 5edffbd2510a731f3276c68b6f24f641e73e8a4b\n## Breaking changes\nProxy path changed\n## Migration\nRemove rewrite\n## Rollback\nRestore snapshot\n## Verification\nRun smoke tests';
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

test('CI rehearses an upgrade, not only a blank database', () => {
    const commands = workflow.jobs.docker.steps.map((step: {run?:string}) => step.run).join('\n');
    expect(commands).toContain('ops/tests/upgrade.sh');
    expect(commands).toContain('ops/tests/storage.sh');
    expect(commands).toContain('SOURCE_REVISION=74a22a6d6f54a76191e8de4dbb098276c3d0c85b');
});

test('smoke rejects lost flags and a legacy proxy that intercepts the editor', () => {
    const script = new URL('../check-frontend-api.sh', import.meta.url).pathname;
    const run = (editor: string, legacy = '', issuer = '') => Bun.spawnSync(['bash', '-c', `
        curl() {
          local file
          while [ "$1" != -o ]; do shift; done
          file=$2
          case "\${@: -1}" in
            */api/tracks*) echo '{"type":"FeatureCollection","features":[]}' > "$file" ;;
            */api/feature-flags) echo '{"auth":false,"editor":true}' > "$file" ;;
            */tracks/*) if [ -n "$LEGACY" ]; then echo 404; else echo '200 text/html'; fi; return ;;
          esac
          echo '200 application/json'
        }
        export -f curl
        bash "$1" https://example.invalid
    `, 'smoke', script], {env:{...process.env, EXPECT_EDITOR:editor, LEGACY:legacy, EXPECT_OIDC_ISSUER:issuer}}).exitCode;
    expect(run('true')).toBe(0);
    expect(run('false')).not.toBe(0);
    expect(run('true','legacy')).not.toBe(0);
    expect(run('true', '', 'https://id.example/auth/v1')).not.toBe(0);
});

test('migration policy and version tags are enforced before promotion', () => {
    const steps = JSON.stringify(workflow.jobs.publish.steps);
    expect(steps).toContain('RUN_BROWSER');
    expect(steps).toContain('actions/upload-artifact');
    expect(workflow.jobs.promote.needs).toBe('publish');
    const promotion = JSON.stringify(workflow.jobs.promote.steps);
    expect(promotion).toContain('actions/download-artifact');
    expect(promotion).toContain('promote.sh');
    expect(promotion).not.toContain('build-push-action');
    expect(steps).toContain('trackly-release.json');
    expect(JSON.stringify(workflow.jobs.docker.steps)).toContain('check-migrations.sh');
    expect(validate('v2.0.0', notes.replace('Remove rewrite','N/A'))).not.toBe(0);
    expect(validate('v2.0.0', notes.replace('Run smoke tests','-'))).not.toBe(0);
    expect(validate('v2.0.0', notes.replace(/^Upgrade from:.*\n/,' '))).not.toBe(0);
    expect(validate('v1.0.1', notes.replace('5edffbd2510a731f3276c68b6f24f641e73e8a4b','v1.0.0'))).not.toBe(0);
});

test('release notes reject Markdown placeholders, unverified commits and self-upgrades', () => {
    for (const body of ['None', '- [ ] TODO', '`TBD`', 'N/A', 'Нет']) {
        expect(validate('v2.0.0', notes.replace('Run smoke tests', body))).not.toBe(0);
    }
    expect(validate('v2.0.0', notes.replace(/from: .+/, 'from: 0123456'))).not.toBe(0);
    expect(validate('v2.0.0', notes.replace(/from: .+/, 'from: v2.0.0'))).not.toBe(0);
    expect(validate('v2.0.0', notes.replace('Proxy path changed', 'None'))).toBe(0);
});
