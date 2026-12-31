import { expect, test } from 'bun:test';

const workflow = Bun.YAML.parse(await Bun.file(new URL('../../workflows/ci.yaml', import.meta.url)).text());
type Step = { run?: string; uses?: string; if?: string; with?: Record<string, unknown> };

for (const [job, command] of [['backend', 'cargo llvm-cov --locked'], ['frontend', 'bun run test --coverage']]) {
    test(`${job} produces one LCOV report and sends only that report to Codecov`, () => {
        const steps: Step[] = workflow.jobs[job].steps;
        const index = steps.findIndex(step => step.run?.includes(command));
        expect(index).toBeGreaterThan(-1);
        const upload = steps.find(step => step.uses?.startsWith('codecov/codecov-action@'));
        expect(steps.indexOf(upload!)).toBeGreaterThan(index);
        expect(upload?.if).toContain("github.event_name == 'push'");
        expect(upload?.if).toContain("github.ref == 'refs/heads/master'");
        expect(upload?.with).toMatchObject({
            files: `./${job}/coverage/lcov.info`, flags: job, disable_search: true,
            token: '${{ secrets.CODECOV_TOKEN }}',
        });
    });
}
