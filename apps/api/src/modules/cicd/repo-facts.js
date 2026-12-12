import { posix } from 'node:path';
import { isObj } from './workflow-parse.js';
const IGNORED = /(?:^|\/)(?:node_modules|vendor|dist|build|\.git)\//;
const TEST_PATH =
  /(?:^|\/)(?:__tests__|tests?|spec)\/|\.(?:test|spec)\.[cm]?[jt]sx?$|(?:^|\/)test_[^/]+\.py$|_test\.(?:py|go)$|(?:^|\/)src\/test\//i;
const SOURCE_JS = /\.(?:[cm]?jsx?|tsx?)$/;
const ECOSYSTEMS = [
  ['node', /(?:^|\/)package\.json$/],
  ['maven', /(?:^|\/)pom\.xml$/],
  ['gradle', /(?:^|\/)(?:build|settings)\.gradle(?:\.kts)?$/],
  ['python', /(?:^|\/)(?:requirements\.txt|pyproject\.toml|setup\.py|Pipfile)$/],
  ['go', /(?:^|\/)go\.mod$/],
  ['rust', /(?:^|\/)Cargo\.toml$/],
  ['dotnet', /\.(?:sln|csproj)$/],
];
export const isRealTestScript = (s) =>
  typeof s === 'string' && s.trim() !== '' && !/no test specified/i.test(s);

// Facts about the real repository, built from its git tree and package.json files.

// exists() and dirExists() answer true, false, or null (unknown) when GitHub truncated the tree.

export function buildRepoFacts({
  paths = [],
  truncated = false,
  packageJsons = [],
  isPrivate = null,
  reviewStats = null,
  reviewedAt = null,
}) {
  const fileSet = new Set(paths);
  const dirs = new Set(['.']);
  for (const p of paths) {
    const parts = p.split('/');
    for (let i = 1; i < parts.length; i += 1) dirs.add(parts.slice(0, i).join('/'));
  }
  const files = paths.filter((p) => !IGNORED.test(p));
  const ecosystems = ECOSYSTEMS.filter(([, re]) => files.some((p) => re.test(p))).map(([name]) => name);
  const testFileCount = files.filter((p) => TEST_PATH.test(p)).length;
  const packages = new Map();
  for (const { path, json } of packageJsons) {
    if (!isObj(json)) continue;
    packages.set(posix.dirname(path), {
      path,
      scripts: isObj(json.scripts) ? json.scripts : {},
      engines: isObj(json.engines) ? json.engines : {},
    });
  }
  return {
    truncated,
    isPrivate,
    ecosystems,
    packages,
    dirs,
    fileSet,
    testFileCount,
    hasTests: testFileCount > 0,
    jsFileCount: files.filter((p) => SOURCE_JS.test(p)).length,
    review: {
      done: Boolean(reviewedAt),
      findings: reviewStats?.findings ?? 0,
      errors: reviewStats?.errors ?? 0,
      warnings: reviewStats?.warnings ?? 0,
    },
    exists: (p) => (fileSet.has(p) ? true : truncated ? null : false),
    dirExists: (d) => (dirs.has(d) ? true : truncated ? null : false),
    packageFor: (dir) => (dir == null ? null : (packages.get(dir) ?? null)),
  };
}
export const summarizeFacts = (facts) => ({
  ecosystems: facts.ecosystems,
  testFiles: facts.testFileCount,
  packages: [...facts.packages.keys()],
  truncated: facts.truncated,
  review: facts.review,
});
