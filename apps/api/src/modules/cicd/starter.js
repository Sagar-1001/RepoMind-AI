import { isRealTestScript } from './repo-facts.js';

// A deterministic starter workflow built from the detected stack. These are templates, not AI output.

function nodeSteps(facts) {
  const root = facts.packageFor('.');
  const scripts = root?.scripts ?? {};
  const yarn = facts.exists('yarn.lock') === true;
  const npmLock = facts.exists('package-lock.json') === true || facts.exists('npm-shrinkwrap.json') === true;

  const notes = [];
  if (facts.exists('pnpm-lock.yaml') === true) {
    notes.push(
      'This repository uses pnpm. Add the pnpm/action-setup step before setup-node. This starter assumes npm or yarn.',
    );
  }

  const cache = yarn ? 'yarn' : npmLock ? 'npm' : null;
  const lines = [
    '      - uses: actions/setup-node@v6',
    '        with:',
    '          node-version: lts/*',
    ...(cache ? [`          cache: ${cache}`] : []),
    yarn
      ? '      - run: yarn install --frozen-lockfile'
      : npmLock
        ? '      - run: npm ci'
        : '      - run: npm install',
  ];

  const runner = yarn ? 'yarn' : 'npm run';
  if (scripts.lint) lines.push(`      - run: ${runner} lint`);
  if (isRealTestScript(scripts.test)) lines.push(yarn ? '      - run: yarn test' : '      - run: npm test');
  else
    notes.push(
      'package.json has no real "test" script, so no test step was added. Add tests, then add a test step.',
    );
  if (scripts.build) lines.push(`      - run: ${runner} build`);
  if (!npmLock && !yarn) {
    notes.push(
      'No lockfile was found. Commit package-lock.json so installs are reproducible, then switch the install step to "npm ci".',
    );
  }

  return { lines, notes };
}

const BUILDERS = {
  node: nodeSteps,

  maven: () => ({
    lines: [
      '      - uses: actions/setup-java@v4',
      '        with:',
      '          distribution: temurin',
      "          java-version: '21'",
      '          cache: maven',
      '      - run: mvn -B verify',
    ],
    notes: ['Set java-version to the version your project targets.'],
  }),

  gradle: (facts) => ({
    lines: [
      '      - uses: actions/setup-java@v4',
      '        with:',
      '          distribution: temurin',
      "          java-version: '21'",
      '          cache: gradle',
      facts.exists('gradlew') === true ? '      - run: ./gradlew build' : '      - run: gradle build',
    ],
    notes: ['Set java-version to the version your project targets.'],
  }),

  python: (facts) => {
    const reqs = facts.exists('requirements.txt') === true;
    const notes = [];
    if (!facts.hasTests) notes.push('No tests were found, so no pytest step was added.');
    return {
      lines: [
        '      - uses: actions/setup-python@v5',
        '        with:',
        "          python-version: '3.x'",
        ...(reqs ? ['          cache: pip', '      - run: pip install -r requirements.txt'] : []),
        ...(facts.hasTests ? ['      - run: pip install pytest', '      - run: pytest'] : []),
      ],
      notes,
    };
  },

  go: () => ({
    lines: [
      '      - uses: actions/setup-go@v5',
      '        with:',
      '          go-version-file: go.mod',
      '      - run: go build ./...',
      '      - run: go test ./...',
    ],
    notes: [],
  }),
};

export function generateStarter(facts, repo = {}) {
  const ecosystem = ['node', 'maven', 'gradle', 'python', 'go'].find((e) => facts.ecosystems.includes(e));
  if (!ecosystem) return null;

  const branch = /^[A-Za-z0-9._/-]+$/.test(repo.defaultBranch ?? '') ? repo.defaultBranch : 'main';
  const { lines, notes } = BUILDERS[ecosystem](facts);

  const head = [
    'name: CI',
    'on:',
    '  push:',
    `    branches: [${branch}]`,
    '  pull_request:',
    'permissions:',
    '  contents: read',
    'concurrency:',
    '  group: ci-${{ github.ref }}',
    '  cancel-in-progress: true',
    'jobs:',
    '  ci:',
    '    runs-on: ubuntu-latest',
    '    timeout-minutes: 15',
    '    steps:',
    '      - uses: actions/checkout@v6',
  ];

  const others = facts.ecosystems.filter((e) => e !== ecosystem);
  if (others.length)
    notes.push(`This repository also contains ${others.join(', ')} code. Add steps for it if needed.`);
  notes.push('Action versions were current when this checker was written. Dependabot can keep them updated.');

  return {
    path: '.github/workflows/ci.yml',
    ecosystem,
    yaml: `${[...head, ...lines].join('\n')}\n`,
    notes,
  };
}
