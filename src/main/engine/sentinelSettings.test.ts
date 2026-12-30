import { describe, expect, it } from 'vitest';
import { preservesChecks } from './sentinelSettings';

describe('settings of a verified shared repair', () => {
  const file = 'vitest.config.ts';
  const config =
    'export default defineConfig({ test: { maxWorkers: workers, exclude: excluded } });';
  const limit = 'Math.max(1, Math.floor(os.availableParallelism() / 2))';
  const before = "const workers = process.env['CI']\n  ? undefined\n  : " + limit + ';\n' + config;
  const after = [
    '// Leave dedicated CI alone.',
    "const dedicated = process.env['CI'] && process.env['GRITSHIP_ISOLATED_CHECK'] !== '1';",
    'const workers = dedicated ? undefined : ' + limit + ';',
    config,
  ].join('\n');

  it('accepts changing only worker allocation, including an isolated CI limit', () => {
    expect(preservesChecks(file, before, after)).toBe(true);
    expect(
      preservesChecks(file, config.replace(': workers', ': 8'), config.replace(': workers', ': 4')),
    ).toBe(true);
  });

  it('does not treat a setting inside a test selection string as a worker limit', () => {
    const pattern = "export default { test: { include: ['maxWorkers: 8,*.ts'] } };";
    expect(preservesChecks(file, pattern, pattern.replace('8', '4'))).toBe(false);
  });

  it.each([
    after.replace('exclude: excluded', 'exclude: []'),
    after.replace('exclude: excluded', 'passWithNoTests: true'),
    after.replace('excluded', '[dedicated]'),
    after.replace('os.availableParallelism()', 'launch()'),
    after.replace("'CI'", "'PAYMENT_KEY'"),
    after.replace('const workers', 'start(); const workers'),
    after.replace('dedicated CI alone.', 'dedicated CI alone.\u2028start();'),
    after.replace('dedicated ?', 'true /* ?'),
    after.replace('maxWorkers:', 'retry:'),
  ])('leaves other code for review (%#)', (candidate) => {
    expect(preservesChecks(file, before, candidate)).toBe(false);
  });

  it('allows additional Turbo build prerequisites without replacing any original task or dependency', () => {
    const turbo = (dependsOn: string[], more = {}) =>
      JSON.stringify({ tasks: { test: { dependsOn }, ...more } });
    const old = turbo(['build']);
    expect(preservesChecks('turbo.json', old, turbo(['build', '@app/cli#build']))).toBe(true);
    for (const changed of [
      turbo(['^build']),
      turbo(['build', 'deploy']),
      turbo(['build'], { 'app#test': { dependsOn: ['^build'] } }),
      old.replace('"build"', '"build"],"dependsOn":["^build"'),
      '{}',
      '{',
    ])
      expect(preservesChecks('turbo.json', old, changed)).toBe(false);
  });
});
