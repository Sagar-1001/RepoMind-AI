import test from 'node:test';
import assert from 'node:assert/strict';
import { parseWorkflow } from './workflow-parse.js';
import { buildRepoFacts } from './repo-facts.js';
import { analyzeCicd } from './analyze.js';
import { minMajor } from './rules.js';

const yml = (...lines) => `${lines.join('\n')}\n`;
const pkg = (json, path = 'package.json') => ({ path, json });

function run({ workflows = {}, paths = [], packages = [], repo = {}, review = null } = {}) {
  const repoInfo = { private: true, defaultBranch: 'main', ...repo };
  const parsed = Object.entries(workflows).map(([name, text]) =>
    parseWorkflow(text, `.github/workflows/${name}`, 'sha'),
  );
  const facts = buildRepoFacts({
    paths: [...paths, ...packages.map((p) => p.path)],
    packageJsons: packages,
    isPrivate: repoInfo.private,
    reviewStats: review,
    reviewedAt: review ? new Date() : null,
  });
  const report = analyzeCicd({ workflows: parsed, facts, repo: repoInfo });
  return { report, byId: Object.fromEntries(report.results.map((x) => [x.id, x])) };
}

// A line that starts with a space continues the previous step. Any other line starts a new step.
const ci = (...lines) =>
  yml(
    'name: CI',
    'on: push',
    'jobs:',
    '  a:',
    '    runs-on: ubuntu-latest',
    '    steps:',
    ...lines.map((l) => (l.startsWith(' ') ? `      ${l}` : `      - ${l}`)),
  );

test('a repository with no workflow fails, scores 0 and gets a starter', () => {
  const { report, byId } = run({ packages: [pkg({ scripts: { test: 'node --test' } })] });
  assert.equal(byId['pipeline-exists'].status, 'failed');
  assert.equal(byId['ci-runs-tests'].status, 'not_applicable');
  assert.equal(report.score, 0);
  assert.equal(report.grade, 'F');
  assert.match(report.starter.yaml, /actions\/checkout/);
});

test('CI running "npm test" with a placeholder script fails, with the right line', () => {
  const { byId } = run({
    workflows: { 'ci.yml': ci('uses: actions/checkout@v6', 'run: npm ci', 'run: npm test') },
    packages: [pkg({ scripts: { test: 'echo "Error: no test specified" && exit 1' } })],
    paths: ['package-lock.json'],
  });
  assert.equal(byId['ci-runs-tests'].status, 'failed');
  assert.equal(byId['ci-runs-tests'].evidence[0].line, 9);
});

test('tests that exist but are never run by CI fail', () => {
  const { byId } = run({
    workflows: { 'ci.yml': ci('run: npm run build') },
    packages: [pkg({ scripts: { build: 'vite build' } })],
    paths: ['src/app.test.js'],
  });
  assert.equal(byId['ci-runs-tests'].status, 'failed');
  assert.match(byId['ci-runs-tests'].message, /test files?/);
});

test('missing scripts are found, and "cd client" resolves to client/package.json', () => {
  const { byId } = run({
    workflows: {
      'ci.yml': yml(
        'name: CI',
        'on: push',
        'jobs:',
        '  web:',
        '    runs-on: ubuntu-latest',
        '    steps:',
        '      - run: |',
        '          cd client',
        '          npm ci',
        '          npm run build',
        '          npm run lint',
      ),
    },
    packages: [pkg({ scripts: { build: 'vite build' } }, 'client/package.json')],
  });
  const rule = byId['ci-scripts-exist'];
  assert.equal(rule.status, 'failed');
  assert.match(rule.message, /lint/);
  assert.equal(rule.evidence.length, 1);
  assert.equal(rule.evidence[0].line, 11);
});

test('"npm ci" without a lockfile fails and passes once the lockfile exists', () => {
  const workflows = { 'ci.yml': ci('run: npm ci') };
  const packages = [pkg({ scripts: {} })];
  assert.equal(run({ workflows, packages }).byId['lockfile-matches-install'].status, 'failed');
  assert.equal(
    run({ workflows, packages, paths: ['package-lock.json'] }).byId['lockfile-matches-install'].status,
    'passed',
  );
});

test('a working-directory that does not exist fails', () => {
  const workflows = { 'ci.yml': ci('working-directory: server', '  run: npm ci') };
  assert.equal(run({ workflows, paths: ['api/index.js'] }).byId['working-dirs-exist'].status, 'failed');
  assert.equal(run({ workflows, paths: ['server/index.js'] }).byId['working-dirs-exist'].status, 'passed');
});

test('a Node version below engines.node fails, including values from a matrix', () => {
  assert.equal(minMajor('>=18 <23'), 18);
  assert.equal(minMajor('^20.1.0'), 20);
  assert.equal(minMajor('<=20'), null);
  assert.equal(minMajor('*'), null);

  const packages = [pkg({ engines: { node: '>=20' }, scripts: {} })];
  const matrix = yml(
    'name: CI',
    'on: push',
    'jobs:',
    '  t:',
    '    runs-on: ubuntu-latest',
    '    strategy:',
    '      matrix:',
    '        node: [18, 22]',
    '    steps:',
    '      - uses: actions/setup-node@v6',
    '        with:',
    '          node-version: ${{ matrix.node }}',
  );
  assert.equal(
    run({ workflows: { 'ci.yml': matrix }, packages }).byId['node-engines-match'].status,
    'failed',
  );

  const ok = ci('uses: actions/setup-node@v6', '  with:', '    node-version: 22');
  assert.equal(run({ workflows: { 'ci.yml': ok }, packages }).byId['node-engines-match'].status, 'passed');
});

test('checking out pull request code in pull_request_target is critical and caps the score', () => {
  const wf = yml(
    'name: PR',
    'on:',
    '  pull_request_target:',
    'jobs:',
    '  t:',
    '    runs-on: ubuntu-latest',
    '    steps:',
    '      - uses: actions/checkout@v6',
    '        with:',
    '          ref: ${{ github.event.pull_request.head.sha }}',
    '      - run: npm test',
  );
  const { report, byId } = run({ workflows: { 'pr.yml': wf } });
  assert.equal(byId['no-pr-target-checkout'].status, 'failed');
  assert.equal(byId['no-pr-target-checkout'].severity, 'critical');
  assert.equal(report.cap.severity, 'critical');
  assert.equal(report.score, 40);
});

test('script injection is detected, its severity depends on the trigger, env usage is safe', () => {
  const inject = (on, expr) =>
    yml(
      'name: A',
      `on: ${on}`,
      'jobs:',
      '  t:',
      '    runs-on: ubuntu-latest',
      '    steps:',
      `      - run: echo "\${{ ${expr} }}"`,
    );
  const pr = run({ workflows: { 'a.yml': inject('pull_request', 'github.event.pull_request.title') } });
  assert.equal(pr.byId['no-script-injection'].status, 'failed');
  assert.equal(pr.byId['no-script-injection'].severity, 'high');

  const comment = run({ workflows: { 'a.yml': inject('issue_comment', 'github.event.comment.body') } });
  assert.equal(comment.byId['no-script-injection'].severity, 'critical');

  const safe = yml(
    'name: A',
    'on: pull_request',
    'jobs:',
    '  t:',
    '    runs-on: ubuntu-latest',
    '    steps:',
    '      - env:',
    '          TITLE: ${{ github.event.pull_request.title }}',
    '        run: echo "$TITLE"',
  );
  assert.equal(run({ workflows: { 'a.yml': safe } }).byId['no-script-injection'].status, 'passed');
});

test('hardcoded credentials are found, and their values never reach the report', () => {
  // AWS documentation example, split so scanners ignore this file
  const fakeKey = 'AKIA' + 'IOSFODNN7EXAMPLE';
  const withEnv = (...envLines) =>
    yml(
      'name: S',
      'on: push',
      'jobs:',
      '  a:',
      '    runs-on: ubuntu-latest',
      '    env:',
      ...envLines,
      '    steps:',
      '      - run: echo hi',
    );
  const hard = run({ workflows: { 's.yml': withEnv(`      AWS_KEY: ${fakeKey}`) } });
  assert.equal(hard.byId['no-hardcoded-secrets'].status, 'failed');
  assert.equal(hard.byId['no-hardcoded-secrets'].evidence[0].line, 7);
  assert.ok(!JSON.stringify(hard.report).includes(fakeKey));

  const soft = run({
    workflows: {
      's.yml': withEnv('      DB_PASSWORD: hunter2hunter2', '      API_TOKEN: ${{ secrets.API_TOKEN }}'),
    },
  });
  assert.equal(soft.byId['no-hardcoded-secrets'].status, 'warning');
  assert.equal(soft.byId['no-hardcoded-secrets'].evidence.length, 1);

  assert.equal(
    run({ workflows: { 's.yml': ci('run: echo hi') } }).byId['no-hardcoded-secrets'].status,
    'passed',
  );
});

test('actions on a branch fail, third-party tags warn, SHAs and GitHub actions pass', () => {
  const sha = '0123456789abcdef0123456789abcdef01234567';
  const branch = run({
    workflows: { 'a.yml': ci('uses: actions/checkout@v6', 'uses: some-org/deploy-action@main') },
  });
  assert.equal(branch.byId['actions-pinned'].status, 'failed');

  const tag = run({
    workflows: {
      'a.yml': ci('uses: actions/checkout@v6', 'uses: other-org/tool@v2', `uses: third/party@${sha}`),
    },
  });
  assert.equal(tag.byId['actions-pinned'].status, 'warning');
  assert.equal(tag.byId['actions-pinned'].evidence.length, 1);

  const good = run({ workflows: { 'a.yml': ci('uses: actions/checkout@v6', `uses: third/party@${sha}`) } });
  assert.equal(good.byId['actions-pinned'].status, 'passed');
});

test('token permissions: write-all fails, none warns, a read-only block passes', () => {
  const body = ['jobs:', '  t:', '    runs-on: ubuntu-latest', '    steps:', '      - run: echo hi'];
  const writeAll = yml('name: P', 'on: push', 'permissions: write-all', ...body);
  const none = yml('name: P', 'on: push', ...body);
  const readOnly = yml('name: P', 'on: push', 'permissions:', '  contents: read', ...body);
  assert.equal(run({ workflows: { 'p.yml': writeAll } }).byId['permissions-least'].status, 'failed');
  assert.equal(run({ workflows: { 'p.yml': none } }).byId['permissions-least'].status, 'warning');
  assert.equal(run({ workflows: { 'p.yml': readOnly } }).byId['permissions-least'].status, 'passed');
});

test('self-hosted runners are dangerous only on public repositories that run pull requests', () => {
  const wf = (on) =>
    yml(
      'name: R',
      `on: ${on}`,
      'jobs:',
      '  t:',
      '    runs-on: [self-hosted, linux]',
      '    steps:',
      '      - run: echo hi',
    );
  const status = (on, isPrivate) =>
    run({ workflows: { 'r.yml': wf(on) }, repo: { private: isPrivate } }).byId['self-hosted-public'].status;
  assert.equal(status('pull_request', false), 'failed');
  assert.equal(status('pull_request', true), 'passed');
  assert.equal(status('push', false), 'passed');
});

test('deploy jobs: from a pull request fails, ungated warns, gated passes', () => {
  const onPr = yml(
    'name: D',
    'on: pull_request',
    'jobs:',
    '  deploy:',
    '    runs-on: ubuntu-latest',
    '    steps:',
    '      - run: npm publish',
  );
  assert.equal(run({ workflows: { 'd.yml': onPr } }).byId['deploy-gated'].status, 'failed');

  const ungated = yml(
    'name: D',
    'on: push',
    'jobs:',
    '  deploy:',
    '    runs-on: ubuntu-latest',
    '    steps:',
    '      - run: kubectl apply -f k8s/',
  );
  assert.equal(run({ workflows: { 'd.yml': ungated } }).byId['deploy-gated'].status, 'warning');

  const gated = yml(
    'name: D',
    'on: push',
    'jobs:',
    '  test:',
    '    runs-on: ubuntu-latest',
    '    steps:',
    '      - run: npm test',
    '  deploy:',
    '    needs: [test]',
    "    if: github.ref == 'refs/heads/main'",
    '    runs-on: ubuntu-latest',
    '    steps:',
    '      - run: npm publish',
  );
  assert.equal(run({ workflows: { 'd.yml': gated } }).byId['deploy-gated'].status, 'passed');
});

test('the generated starter workflow passes this checker with no failures', () => {
  const packages = [pkg({ scripts: { lint: 'eslint .', test: 'node --test', build: 'vite build' } })];
  const paths = ['package-lock.json', 'src/a.test.js'];
  const first = run({ packages, paths });
  assert.ok(first.report.starter);

  const second = run({ packages, paths, workflows: { 'ci.yml': first.report.starter.yaml } });
  assert.deepEqual(
    second.report.results.filter((x) => x.status === 'failed').map((x) => x.id),
    [],
  );
  assert.ok(second.report.score >= 85, `score was ${second.report.score}`);
});
