import {
  AUTO_TRIGGERS,
  BUILD_CMD,
  DEPLOY_RUN,
  DEPLOY_SAFE_IF,
  DEPLOY_USES,
  INSTALL_ANY,
  LINT_CMD,
  PLACEHOLDER,
  PR_HEAD_REF,
  PR_TRIGGERS,
  PRIVILEGED_TRIGGERS,
  REMOTE_EXEC,
  SECRET_KEY,
  SECRET_PATTERNS,
  SECURITY_SCAN,
  TEST_CMD,
  UNTRUSTED_CONTEXT,
} from './patterns.js';
import { isObj, jobsOf, normalizeDir, parseUses, scriptRef } from './workflow-parse.js';
import { isRealTestScript } from './repo-facts.js';

// Every rule is a pure function of { workflows, valid, facts, repo, commands, uses }.

// Statuses: passed | warning | failed | not_verified | not_applicable
const res = (status, message, extra = {}) => ({ status, message, evidence: [], fix: null, ...extra });
const ev = (wf, line, text) => ({
  path: wf.path,
  line,
  ...(text ? { text: String(text).slice(0, 160) } : {}),
});
const cmdEv = (c) => ev(c.wf, c.line, c.cmd);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
function firstHit({ commands, uses }, re) {
  const c = commands.find((x) => re.test(x.cmd));
  if (c) return cmdEv(c);
  const u = uses.find((x) => re.test(x.uses));
  return u ? ev(u.wf, u.line, u.uses) : null;
}
const LOCK = {
  npm: ['package-lock.json', 'npm-shrinkwrap.json'],
  yarn: ['yarn.lock'],
  pnpm: ['pnpm-lock.yaml'],
};
function lockFound(facts, dir, manager) {
  let unknown = false;
  for (const name of LOCK[manager]) {
    const e = facts.exists(dir === '.' ? name : `${dir}/${name}`);
    if (e === true) return true;
    if (e === null) unknown = true;
  }
  return unknown ? null : false;
}

// "18 || 20", ">=18 <23", "^20.1.0" -> the lowest major version mentioned first. "<=20" and "*" -> null.
export function minMajor(range) {
  if (typeof range !== 'string') return null;
  const r = range.trim();
  if (!r || /^<=?/.test(r)) return null;
  const m = /(\d+)/.exec(r);
  return m ? Number(m[1]) : null;
}
function matrixValues(job, key) {
  const matrix = job.strategy?.matrix;
  const values = [];
  if (Array.isArray(matrix?.[key])) values.push(...matrix[key]);
  if (Array.isArray(matrix?.include)) {
    for (const item of matrix.include) if (isObj(item) && item[key] !== undefined) values.push(item[key]);
  }
  return values;
}
function ciMajors(raw, job) {
  const values = [];
  const m = typeof raw === 'string' ? /^\$\{\{\s*matrix\.([\w-]+)\s*\}\}$/.exec(raw.trim()) : null;
  if (m) values.push(...matrixValues(job, m[1]));
  else if (raw !== undefined) values.push(raw);
  return values.map((v) => Number.parseInt(String(v).replace(/^v/i, ''), 10)).filter(Number.isFinite);
}
const stepsOfJob = (job) => (Array.isArray(job.steps) ? job.steps.filter(isObj) : []);
const jobText = (job) =>
  stepsOfJob(job)
    .map((s) => [s.run, s.uses].filter((v) => typeof v === 'string').join('\n'))
    .join('\n');
const jobRunsTests = (job) => TEST_CMD.test(jobText(job));
function needsTests(jobs, id, seen = new Set()) {
  const job = jobs[id];
  if (!isObj(job) || seen.has(id)) return false;
  seen.add(id);
  return []
    .concat(job.needs ?? [])
    .some((n) => (isObj(jobs[n]) && jobRunsTests(jobs[n])) || needsTests(jobs, n, seen));
}
function isDeployJob(job) {
  if (DEPLOY_RUN.test(jobText(job))) return true;
  if (stepsOfJob(job).some((s) => typeof s.uses === 'string' && DEPLOY_USES.test(s.uses))) return true;
  return job.environment !== undefined; // GitHub "environments" exist for deployments
}
const usesSelfHosted = (runsOn) => JSON.stringify(runsOn ?? '').includes('self-hosted');
const FIRST_PARTY = new Set(['actions', 'github']);
const KEY_VALUE = /^\s*(?:-\s*)?([A-Za-z_][\w.-]*)\s*:\s*(?:"([^"]*)"|'([^']*)'|([^\s#][^#]*?))\s*(?:#.*)?$/;
function isLiteralSecret(value) {
  return (
    value.length >= 8 &&
    !/\s/.test(value) &&
    !value.includes('${{') &&
    !value.startsWith('$') &&
    !/^(?:true|false|null|\d+)$/i.test(value) &&
    !/^(?:https?:\/\/|\.{0,2}\/)/i.test(value) &&
    !PLACEHOLDER.test(value)
  );
}
const INJECTION_FIX = ['env:', '  TITLE: ${{ github.event.pull_request.title }}', 'run: echo "$TITLE"'].join(
  '\n',
);
const PIN_FIX =
  'uses: owner/action@<full 40-character commit SHA>  # v1.2.3\n# Dependabot can keep pinned SHAs up to date.';
export const RULES = [
  // ---------------------------------------------------------------- Pipeline
  {
    id: 'pipeline-exists',
    title: 'A CI pipeline exists',
    category: 'Pipeline',
    severity: 'high',
    weight: 10,
    requiresWorkflows: false,
    why: 'Without an automated pipeline nothing checks the code before it reaches the main branch.',
    check: ({ workflows }) =>
      workflows.length
        ? res('passed', `Found ${plural(workflows.length, 'workflow file')} in .github/workflows.`, {
            evidence: workflows.slice(0, 5).map((w) => ({ path: w.path, line: 1 })),
          })
        : res('failed', 'No GitHub Actions workflow was found in .github/workflows.', {
            fix: 'Add a workflow file. A starter generated from this repository is shown on this page.',
          }),
  },
  {
    id: 'workflow-valid',
    title: 'Workflow files are valid YAML',
    category: 'Pipeline',
    severity: 'high',
    weight: 5,
    requiresWorkflows: false,
    why: 'GitHub silently refuses to run a workflow it cannot parse, so a typo means no checks at all.',
    check: ({ workflows }) => {
      if (!workflows.length) return res('not_applicable', 'There are no workflow files.');
      const bad = workflows.filter((w) => !w.ok);
      if (bad.length) {
        return res(
          'failed',
          `${plural(bad.length, 'workflow file')} cannot be parsed, so GitHub will not run ${bad.length === 1 ? 'it' : 'them'}.`,
          { evidence: bad.map((w) => ({ path: w.path, line: w.error.line, text: w.error.message })) },
        );
      }
      return res('passed', 'All workflow files are valid YAML.');
    },
  },
  {
    id: 'triggers-on-changes',
    title: 'Runs automatically when code changes',
    category: 'Pipeline',
    severity: 'medium',
    weight: 6,
    why: 'A pipeline that only runs by hand or on a schedule does not protect the main branch.',
    check: ({ valid, repo }) => {
      const auto = valid.filter((wf) => wf.triggers.some((t) => AUTO_TRIGGERS.has(t)));
      if (auto.length) {
        return res('passed', `${plural(auto.length, 'workflow')} run on pushes or pull requests.`, {
          evidence: auto.slice(0, 3).map((wf) => ev(wf, wf.locate(['on']), `on: ${wf.triggers.join(', ')}`)),
        });
      }
      const fix = `on:\n  push:\n    branches: [${repo.defaultBranch || 'main'}]\n  pull_request:`;
      return valid.some((wf) => wf.triggers.length)
        ? res(
            'warning',
            'Workflows only run manually, on a schedule or on releases. Code changes are not checked automatically.',
            { fix },
          )
        : res(
            'failed',
            'No workflow has a trigger (the "on:" key is missing), so none of them will ever run.',
            { fix },
          );
    },
  },

  // ----------------------------------------- Reality checks (pipeline vs repo)
  {
    id: 'ci-runs-tests',
    title: 'CI really runs the tests',
    category: 'Reality check',
    severity: 'high',
    weight: 14,
    why: 'A "test" step that fails on a placeholder script or never exists gives false confidence.',
    check: ({ commands, facts }) => {
      const bad = commands.filter((c) => {
        if (scriptRef(c.cmd) !== 'test') return false;
        const pkg = facts.packageFor(c.cwd);
        return pkg && !isRealTestScript(pkg.scripts.test);
      });
      if (bad.length) {
        return res(
          'failed',
          'CI runs "npm test", but package.json has no real test script (it is missing or still the "no test specified" placeholder). That step fails or tests nothing.',
          {
            evidence: bad.map(cmdEv),
            fix: 'Add a real "test" script to package.json, for example:\n"scripts": { "test": "node --test" }',
          },
        );
      }
      const ran = commands.filter((c) => TEST_CMD.test(c.cmd));
      if (ran.length) {
        return res('passed', `CI runs tests in ${plural(ran.length, 'step')}.`, {
          evidence: ran.slice(0, 3).map(cmdEv),
        });
      }
      const pkgHasTests = [...facts.packages.values()].some((p) => isRealTestScript(p.scripts.test));
      if (facts.hasTests || pkgHasTests) {
        const what = facts.testFileCount ? plural(facts.testFileCount, 'test file') : 'a "test" script';
        return res(
          'failed',
          `This repository has automated tests (${what}) but no CI step runs them, so broken code can be merged.`,
          { fix: '- run: npm test' },
        );
      }
      if (!facts.ecosystems.length)
        return res('not_applicable', 'No buildable project was detected, so there is nothing to test.');
      return res(
        'warning',
        'No automated tests were found in the repository or in CI. Add tests first, then a CI step that runs them.',
      );
    },
  },
  {
    id: 'ci-scripts-exist',
    title: 'Scripts that CI calls exist',
    category: 'Reality check',
    severity: 'high',
    weight: 6,
    why: 'CI fails immediately when it calls an npm script that is not in package.json.',
    check: ({ commands, facts }) => {
      const missing = [];
      let checked = 0;
      for (const c of commands) {
        const name = scriptRef(c.cmd);
        if (!name || name === 'test') continue;
        const pkg = facts.packageFor(c.cwd);
        if (!pkg) continue;
        checked += 1;
        if (!pkg.scripts[name]) missing.push({ c, name });
      }
      if (missing.length) {
        const names = [...new Set(missing.map((m) => m.name))].join(', ');
        return res(
          'failed',
          `CI calls ${plural(new Set(missing.map((m) => m.name)).size, 'script')} that ${missing.length === 1 ? 'is' : 'are'} not in package.json: ${names}.`,
          {
            evidence: missing.map((m) => cmdEv(m.c)),
            fix: 'Add the script to "scripts" in the right package.json, or correct the command name in the workflow.',
          },
        );
      }
      return checked
        ? res('passed', `All ${plural(checked, 'script call')} in CI point to scripts that exist.`)
        : res('not_applicable', 'CI does not call any package.json scripts.');
    },
  },
  {
    id: 'lockfile-matches-install',
    title: 'Install commands match the lockfile',
    category: 'Reality check',
    severity: 'high',
    weight: 6,
    why: '"npm ci" and cache settings need a lockfile. Without it the step fails, or installs are not reproducible.',
    check: ({ commands, uses, facts }) => {
      const problems = [];
      const advisories = [];
      let checked = 0;
      for (const c of commands) {
        if (c.cwd === null) continue;
        let manager = null;
        let strict = false;
        if (/^npm\s+ci\b/.test(c.cmd)) {
          manager = 'npm';
          strict = true;
        } else if (/^npm\s+(?:install|i)(?:\s+--?[\w-]+(?:=\S+)?)*\s*$/.test(c.cmd)) {
          manager = 'npm';
        } else if (/^yarn\s+install\b.*--(?:frozen-lockfile|immutable)/.test(c.cmd)) {
          manager = 'yarn';
          strict = true;
        } else if (/^pnpm\s+(?:install|i)\b.*--frozen-lockfile/.test(c.cmd)) {
          manager = 'pnpm';
          strict = true;
        }
        if (!manager) continue;
        checked += 1;
        const found = lockFound(facts, c.cwd, manager);
        if (strict && found === false)
          problems.push(ev(c.wf, c.line, `${c.cmd} (no ${LOCK[manager][0]} in ${c.cwd})`));
        if (!strict && found === true) advisories.push(cmdEv(c));
      }
      for (const u of uses) {
        if (!/^actions\/setup-node@/.test(u.uses)) continue;
        const manager = String(u.with.cache ?? '').toLowerCase();
        if (!LOCK[manager] || u.with['cache-dependency-path'] !== undefined) continue;
        checked += 1;
        if (lockFound(facts, '.', manager) === false) {
          problems.push(
            ev(u.wf, u.line, `cache: ${manager} needs ${LOCK[manager][0]} in the repository root`),
          );
        }
      }
      if (problems.length) {
        return res('failed', 'CI needs a lockfile that is not in the repository, so these steps fail.', {
          evidence: problems,
          fix: 'Commit the lockfile (run "npm install" locally and commit package-lock.json), or use the matching install command.',
        });
      }
      if (advisories.length) {
        return res(
          'warning',
          'CI uses "npm install" although a lockfile exists. "npm ci" is faster and gives reproducible installs.',
          { evidence: advisories, fix: '- run: npm ci' },
        );
      }
      return checked
        ? res('passed', 'Install commands and cache settings match the lockfiles.')
        : res('not_applicable', 'No install step uses a lockfile.');
    },
  },
  {
    id: 'working-dirs-exist',
    title: 'Folders and paths used by CI exist',
    category: 'Reality check',
    severity: 'high',
    weight: 5,
    why: 'A working-directory that does not exist fails the step immediately. This is common after moving folders in a monorepo.',
    check: ({ valid, uses, facts }) => {
      const dirs = [];
      const add = (wf, value, keys) => {
        if (value === undefined || value === null) return;
        const dir = normalizeDir(value);
        if (dir && dir !== '.') dirs.push({ wf, dir, line: wf.locate(keys) });
      };
      for (const wf of valid) {
        add(wf, wf.data.defaults?.run?.['working-directory'], ['defaults', 'run', 'working-directory']);
        for (const [id, job] of jobsOf(wf)) {
          add(wf, job.defaults?.run?.['working-directory'], [
            'jobs',
            id,
            'defaults',
            'run',
            'working-directory',
          ]);
          if (Array.isArray(job.steps)) {
            job.steps.forEach((step, i) => {
              if (isObj(step))
                add(wf, step['working-directory'], ['jobs', id, 'steps', i, 'working-directory']);
            });
          }
        }
      }
      const files = [];
      for (const u of uses) {
        const dep = u.with['cache-dependency-path'];
        if (typeof dep === 'string' && !/[*?[{$\n]/.test(dep))
          files.push({ wf: u.wf, file: dep.replace(/^\.\//, ''), line: u.line });
      }
      const missingDirs = dirs.filter((d) => facts.dirExists(d.dir) === false);
      const missingFiles = files.filter((f) => facts.exists(f.file) === false);
      if (missingDirs.length || missingFiles.length) {
        return res('failed', 'CI refers to folders or files that do not exist in this repository.', {
          evidence: [
            ...missingDirs.map((d) => ev(d.wf, d.line, `working-directory: ${d.dir}`)),
            ...missingFiles.map((f) => ev(f.wf, f.line, `cache-dependency-path: ${f.file}`)),
          ],
          fix: 'Update the path in the workflow to the folder or file that really exists.',
        });
      }
      const total = dirs.length + files.length;
      return total
        ? res('passed', `All ${plural(total, 'path')} used by CI exist in the repository.`)
        : res('not_applicable', 'CI does not use custom folders or cache paths.');
    },
  },
  {
    id: 'node-engines-match',
    title: 'Node version in CI satisfies package.json',
    category: 'Reality check',
    severity: 'medium',
    weight: 3,
    why: 'Testing on a Node version the project does not support gives results that do not match production.',
    check: ({ uses, facts }) => {
      const root = facts.packageFor('.');
      const range = root?.engines?.node;
      const need = minMajor(range);
      if (need === null)
        return res('not_applicable', 'package.json has no usable "engines.node" to compare with.');
      const found = [];
      for (const u of uses) {
        if (!u.step || !/^actions\/setup-node@/.test(u.uses)) continue;
        for (const major of ciMajors(u.with['node-version'], u.job)) found.push({ u, major });
      }
      if (!found.length)
        return res('not_verified', 'CI does not set a literal Node version that can be compared.');
      const lower = found.filter((f) => f.major < need);
      if (lower.length) {
        return res(
          'failed',
          `CI tests Node ${[...new Set(lower.map((f) => f.major))].join(', ')}, but package.json requires "${range}".`,
          {
            evidence: lower.map((f) => ev(f.u.wf, f.u.line, `node-version ${f.major}`)),
            fix: `Use a Node version that satisfies "${range}" in setup-node, or relax "engines.node".`,
          },
        );
      }
      return res(
        'passed',
        `CI tests Node ${[...new Set(found.map((f) => f.major))].sort((a, b) => a - b).join(', ')}, which satisfies "${range}".`,
      );
    },
  },
  {
    id: 'ci-runs-build',
    title: 'CI builds the project',
    category: 'Reality check',
    severity: 'medium',
    weight: 6,
    why: 'If the build is never run in CI, a broken build is only found after merging.',
    check: (ctx) => {
      const { commands, facts } = ctx;
      const compiled = facts.ecosystems.some((e) => ['maven', 'gradle', 'go', 'rust', 'dotnet'].includes(e));
      const hasBuildScript = [...facts.packages.values()].some((p) => p.scripts.build);
      if (!compiled && !hasBuildScript)
        return res('not_applicable', 'Nothing in this repository needs a separate build step.');
      const hit =
        firstHit(ctx, BUILD_CMD) ??
        (compiled ? commands.filter((c) => TEST_CMD.test(c.cmd)).map(cmdEv)[0] : null);
      return hit
        ? res('passed', 'CI builds the project.', { evidence: [hit] })
        : res(
            'warning',
            'The project can be built, but CI never builds it. Build errors would only show up after merging.',
            {
              fix: hasBuildScript
                ? '- run: npm run build'
                : '# add the build command for your stack, for example: mvn -B verify',
            },
          );
    },
  },
  {
    id: 'lint-in-ci',
    title: 'CI lints the code',
    category: 'Quality',
    severity: 'medium',
    weight: 5,
    why: 'Static checks catch simple bugs before review. Without them, known problems keep reaching the main branch.',
    check: (ctx) => {
      const { facts } = ctx;
      if (!facts.ecosystems.length)
        return res('not_applicable', 'No project was detected, so there is nothing to lint.');
      const hit = firstHit(ctx, LINT_CMD);
      if (hit) return res('passed', 'CI runs a lint or format check.', { evidence: [hit] });
      const r = facts.review;
      const fix = '- run: npm run lint   # or: npx eslint .';
      if (r.done && r.errors > 0) {
        return res(
          'failed',
          `Our code review found ${r.findings} issues in this repository (${r.errors} errors, ${r.warnings} warnings), but CI never lints. They all reach the main branch unchecked.`,
          { fix },
        );
      }
      if (r.done && r.findings > 0) {
        return res(
          'warning',
          `Our code review found ${r.findings} warnings in this repository, and CI has no lint step to keep them from growing.`,
          { fix },
        );
      }
      return res(
        'warning',
        'CI has no lint or format check, so simple bugs and style problems are not caught before merge.',
        { fix },
      );
    },
  },
  {
    id: 'security-scan',
    title: 'Security or dependency scanning',
    category: 'Security',
    severity: 'medium',
    weight: 8,
    why: 'Known-vulnerable dependencies and code patterns are the most common way pipelines miss real risks.',
    check: (ctx) => {
      const hit = firstHit(ctx, SECURITY_SCAN);
      return hit
        ? res('passed', 'CI runs a security or dependency scan.', { evidence: [hit] })
        : res(
            'warning',
            'No code or dependency scanning step was found (CodeQL, npm audit, Trivy, Semgrep, Gitleaks and similar).',
            {
              fix: '- run: npm audit --audit-level=high\n# Or enable CodeQL under Settings > Code security.',
            },
          );
    },
  },
  {
    id: 'dependency-cache',
    title: 'Dependencies are cached',
    category: 'Quality',
    severity: 'low',
    weight: 3,
    why: 'Caching makes every run faster and cheaper, so people keep the checks switched on.',
    check: ({ commands, uses }) => {
      if (!commands.some((c) => INSTALL_ANY.test(c.cmd)))
        return res('not_applicable', 'No dependency install step was found.');
      const cached = uses.some(
        (u) =>
          /^actions\/cache(?:\/|@)/.test(u.uses) ||
          (/^actions\/setup-(?:node|python|java|dotnet|ruby)@/.test(u.uses) && u.with.cache) ||
          /^actions\/setup-go@/.test(u.uses) ||
          /setup-gradle|gradle-build-action/.test(u.uses),
      );
      return cached
        ? res('passed', 'Dependencies are cached between runs.')
        : res('warning', 'Dependencies are downloaded again on every run.', {
            fix: '- uses: actions/setup-node@v6\n  with:\n    node-version: lts/*\n    cache: npm',
          });
    },
  },
  {
    id: 'dependency-updates',
    title: 'Automatic dependency updates',
    category: 'Security',
    severity: 'low',
    weight: 3,
    why: 'Dependabot or Renovate keeps libraries and pinned actions up to date without anyone remembering to do it.',
    check: ({ facts }) => {
      const names = [
        '.github/dependabot.yml',
        '.github/dependabot.yaml',
        'renovate.json',
        'renovate.json5',
        '.renovaterc',
        '.renovaterc.json',
        '.github/renovate.json',
        '.github/renovate.json5',
      ];
      const states = names.map((n) => facts.exists(n));
      if (states.includes(true)) return res('passed', 'Dependabot or Renovate is configured.');
      if (states.includes(null))
        return res('not_verified', 'The file list from GitHub was incomplete, so this could not be checked.');
      return res('warning', 'No Dependabot or Renovate configuration was found.', {
        fix: '# .github/dependabot.yml\nversion: 2\nupdates:\n  - package-ecosystem: npm\n    directory: /\n    schedule:\n      interval: weekly\n  - package-ecosystem: github-actions\n    directory: /\n    schedule:\n      interval: weekly',
      });
    },
  },

  // ------------------------------------------------------- Security patterns
  {
    id: 'no-pr-target-checkout',
    title: 'No untrusted pull request code in privileged workflows',
    category: 'Security',
    severity: 'critical',
    weight: 12,
    why: 'pull_request_target and workflow_run run with write access and secrets. Checking out the pull request code there lets any contributor run code with those secrets.',
    check: ({ valid, uses }) => {
      const risky = valid.filter((wf) =>
        wf.triggers.some((t) => t === 'pull_request_target' || t === 'workflow_run'),
      );
      if (!risky.length)
        return res('not_applicable', 'No workflow uses pull_request_target or workflow_run.');
      const bad = uses.filter(
        (u) =>
          risky.includes(u.wf) &&
          /^actions\/checkout@/.test(u.uses) &&
          [u.with.ref, u.with.repository].some((v) => typeof v === 'string' && PR_HEAD_REF.test(v)),
      );
      return bad.length
        ? res(
            'failed',
            'A privileged workflow checks out code from the pull request. A malicious pull request can run its own code with your secrets and write access.',
            {
              evidence: bad.map((u) => ev(u.wf, u.line, `ref: ${u.with.ref ?? u.with.repository}`)),
              fix: 'Build and test in a workflow triggered by "pull_request" (read-only, no secrets).\nKeep pull_request_target for labelling or commenting, and never check out the pull request code there.',
            },
          )
        : res('passed', 'Privileged workflows never check out code from the pull request.');
    },
  },
  {
    id: 'no-script-injection',
    title: 'No script injection through GitHub contexts',
    category: 'Security',
    severity: 'high',
    weight: 12,
    why: 'Text like a pull request title or branch name is controlled by the attacker. Placed inside a run script, it becomes shell code.',
    check: ({ valid }) => {
      const found = [];
      let privileged = false;
      for (const wf of valid) {
        const isPriv = wf.triggers.some((t) => PRIVILEGED_TRIGGERS.has(t));
        for (const [id, job] of jobsOf(wf)) {
          if (!Array.isArray(job.steps)) continue;
          job.steps.forEach((step, i) => {
            if (!isObj(step)) return;
            const keys = ['jobs', id, 'steps', i];
            if (typeof step.run === 'string') {
              for (const line of step.run.split('\n')) {
                for (const m of line.matchAll(/\$\{\{([^}]*)\}\}/g)) {
                  if (UNTRUSTED_CONTEXT.test(m[1])) {
                    found.push(ev(wf, wf.locateRun(keys, line.trim()), `\${{ ${m[1].trim()} }} inside run`));
                    if (isPriv) privileged = true;
                  }
                }
              }
            }
            const script = step.with?.script;
            if (/^actions\/github-script@/.test(String(step.uses ?? '')) && typeof script === 'string') {
              for (const m of script.matchAll(/\$\{\{([^}]*)\}\}/g)) {
                if (UNTRUSTED_CONTEXT.test(m[1])) {
                  found.push(
                    ev(wf, wf.locate([...keys, 'with', 'script']), `\${{ ${m[1].trim()} }} inside script`),
                  );
                  if (isPriv) privileged = true;
                }
              }
            }
          });
        }
      }
      if (!found.length)
        return res('passed', 'No attacker-controlled GitHub context is placed inside a script.');
      return res(
        'failed',
        `${plural(found.length, 'script')} place attacker-controlled text (for example a pull request title or branch name) directly inside shell code.`,
        { severity: privileged ? 'critical' : 'high', evidence: found, fix: INJECTION_FIX },
      );
    },
  },
  {
    id: 'no-hardcoded-secrets',
    title: 'No credentials written into workflow files',
    category: 'Security',
    severity: 'critical',
    weight: 12,
    why: 'Anything committed to git is public to everyone with read access, and stays in the history after deletion.',
    check: ({ valid }) => {
      const hard = [];
      const soft = [];
      for (const wf of valid) {
        wf.source.split(/\r?\n/).forEach((line, i) => {
          let hardHit = false;
          for (const [label, re] of SECRET_PATTERNS) {
            if (re.test(line)) {
              hard.push(ev(wf, i + 1, `${label} (value hidden)`));
              hardHit = true;
            }
          }
          if (hardHit || line.trim().startsWith('#')) return;
          const m = KEY_VALUE.exec(line);
          if (!m) return;
          const value = (m[2] ?? m[3] ?? m[4] ?? '').trim();
          if (SECRET_KEY.test(m[1]) && isLiteralSecret(value))
            soft.push(ev(wf, i + 1, `${m[1]}: •••• (value hidden)`));
        });
      }
      const fix =
        'Treat the value as leaked: rotate it now. Then store it as an encrypted secret and use ${{ secrets.NAME }} in the workflow.';
      if (hard.length) {
        return res(
          'failed',
          `${plural(hard.length, 'line')} contain what looks like a real credential. The value is not stored or shown here.`,
          { evidence: hard, fix },
        );
      }
      if (soft.length) {
        return res(
          'warning',
          `${plural(soft.length, 'setting')} look like hardcoded passwords or tokens. Check them.`,
          { evidence: soft, fix },
        );
      }
      return res('passed', 'No credential patterns were found in the workflow files.');
    },
  },
  {
    id: 'actions-pinned',
    title: 'Actions are pinned safely',
    category: 'Security',
    severity: 'high',
    weight: 7,
    why: 'Tags and branches can be moved by the action owner. A compromised action then runs inside your pipeline.',
    check: ({ uses }) => {
      const rows = uses.map((u) => ({ u, p: parseUses(u.uses) })).filter((r) => r.p.kind === 'remote');
      if (!rows.length) return res('not_applicable', 'No external actions are used.');
      const branch = rows.filter((r) => !r.p.sha && r.p.branchLike);
      const tagged = rows.filter((r) => !r.p.sha && !r.p.branchLike && !FIRST_PARTY.has(r.p.owner));
      const toEv = (r) => ev(r.u.wf, r.u.line, r.u.uses);
      if (branch.length) {
        return res(
          'failed',
          `${plural(branch.length, 'action')} follow a moving branch, so the code that runs can change without any commit in your repository.`,
          { evidence: branch.map(toEv), fix: PIN_FIX },
        );
      }
      if (tagged.length) {
        return res(
          'warning',
          `${plural(tagged.length, 'third-party action')} pinned to a tag instead of a commit SHA. Tags can be moved by the action owner.`,
          { evidence: tagged.map(toEv), fix: PIN_FIX },
        );
      }
      return res('passed', 'Every external action is pinned to a commit SHA or comes from GitHub itself.');
    },
  },
  {
    id: 'permissions-least',
    title: 'Least-privilege token permissions',
    category: 'Security',
    severity: 'high',
    weight: 8,
    why: 'Without a permissions block the token may get write access to everything, depending on a repository setting this checker cannot read.',
    check: ({ valid }) => {
      const writeAll = [];
      const missing = [];
      const idToken = [];
      for (const wf of valid) {
        const top = wf.data.permissions;
        const jobs = jobsOf(wf);
        if (top === 'write-all') writeAll.push(ev(wf, wf.locate(['permissions']), 'permissions: write-all'));
        if (isObj(top) && String(top['id-token']) === 'write')
          idToken.push(ev(wf, wf.locate(['permissions']), 'id-token: write for every job'));
        for (const [id, job] of jobs) {
          if (job.permissions === 'write-all')
            writeAll.push(ev(wf, wf.locate(['jobs', id, 'permissions']), `job "${id}": write-all`));
        }
        if (top === undefined) {
          const bare = jobs.filter(([, j]) => j.permissions === undefined);
          if (bare.length) {
            missing.push(
              ev(
                wf,
                wf.locate(['jobs', bare[0][0]]),
                `no "permissions:" block (${plural(bare.length, 'job')} use the repository default)`,
              ),
            );
          }
        }
      }
      const fix = 'permissions:\n  contents: read';
      if (writeAll.length)
        return res('failed', 'A workflow gives the token write access to everything.', {
          evidence: writeAll,
          fix,
        });
      if (missing.length || idToken.length) {
        return res('warning', 'Some workflows do not limit the token, or give every job an OIDC token.', {
          evidence: [...missing, ...idToken],
          fix,
        });
      }
      return res('passed', 'Every workflow limits what the token can do.');
    },
  },
  {
    id: 'no-remote-script-exec',
    title: 'No downloaded script piped into a shell',
    category: 'Security',
    severity: 'medium',
    weight: 4,
    why: '"curl ... | bash" runs whatever the server returns at that moment, with no review and no checksum.',
    check: ({ commands }) => {
      const hits = commands.filter((c) => REMOTE_EXEC.test(c.cmd));
      return hits.length
        ? res('warning', `${plural(hits.length, 'step')} download a script and run it immediately.`, {
            evidence: hits.map(cmdEv),
            fix: 'Download the file, verify a checksum or signature, then run it. Or use a pinned, reviewed action.',
          })
        : res('passed', 'No step pipes a downloaded script into a shell.');
    },
  },
  {
    id: 'self-hosted-public',
    title: 'Self-hosted runners are safe for this repository',
    category: 'Security',
    severity: 'high',
    weight: 8,
    why: 'On a public repository anyone can open a pull request. If that runs on your own machine, they run code on it.',
    check: ({ valid, repo }) => {
      const hits = [];
      for (const wf of valid) {
        for (const [id, job] of jobsOf(wf)) {
          if (usesSelfHosted(job['runs-on'])) {
            hits.push({
              wf,
              id,
              line: wf.locate(['jobs', id, 'runs-on']),
              pr: wf.triggers.some((t) => PR_TRIGGERS.has(t)),
            });
          }
        }
      }
      if (!hits.length) return res('not_applicable', 'No self-hosted runners are used.');
      if (typeof repo.private !== 'boolean')
        return res('not_verified', 'Could not tell whether the repository is public.');
      if (repo.private) return res('passed', 'Self-hosted runners are used, but the repository is private.');
      const risky = hits.filter((h) => h.pr);
      if (risky.length) {
        return res(
          'failed',
          'This public repository runs pull request workflows on a self-hosted runner. Anyone can open a pull request and run code on that machine.',
          {
            evidence: risky.map((h) => ev(h.wf, h.line, `job "${h.id}" runs on self-hosted`)),
            fix: 'Use GitHub-hosted runners for pull requests on public repositories, or limit self-hosted runners to pushes to protected branches.',
          },
        );
      }
      return res('passed', 'Self-hosted runners are only used for pushes, not for pull requests.');
    },
  },
  {
    id: 'deploy-gated',
    title: 'Deploys are gated and never run from pull requests',
    category: 'Security',
    severity: 'high',
    weight: 10,
    why: 'A deploy that runs on pull requests, or without tests in front of it, can ship untested or untrusted code.',
    check: ({ valid, repo }) => {
      const problems = [];
      const ungated = [];
      let found = 0;
      for (const wf of valid) {
        const jobs = isObj(wf.data.jobs) ? wf.data.jobs : {};
        const onPr = wf.triggers.some((t) => t === 'pull_request' || t === 'pull_request_target');
        for (const [id, job] of Object.entries(jobs)) {
          if (!isObj(job) || !isDeployJob(job)) continue;
          found += 1;
          const line = wf.locate(['jobs', id]);
          if (onPr && !DEPLOY_SAFE_IF.test(String(job.if ?? ''))) {
            problems.push(ev(wf, line, `job "${id}" can deploy from a pull request`));
            continue;
          }
          const gated = wf.triggers.includes('workflow_run') || jobRunsTests(job) || needsTests(jobs, id);
          if (!gated) ungated.push(ev(wf, line, `job "${id}" deploys without a test job in front of it`));
        }
      }
      if (!found) return res('not_applicable', 'No deploy or publish job was detected.');
      const fix = `deploy:\n  needs: [test]\n  if: github.ref == 'refs/heads/${repo.defaultBranch || 'main'}' && github.event_name == 'push'`;
      if (problems.length) {
        return res(
          'failed',
          'A deploy job runs on pull requests, so anyone who opens one can trigger a release.',
          { evidence: problems, fix },
        );
      }
      if (ungated.length) {
        return res('warning', 'A deploy job has no test job in front of it, so untested code can go live.', {
          evidence: ungated,
          fix,
        });
      }
      return res('passed', 'Deploy jobs only run after tests and not from pull requests.');
    },
  },
];
