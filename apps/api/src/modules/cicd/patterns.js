// Regexes and sets used by the rules. None of them use the "g" flag, so .test() is safe to reuse.

export const TEST_CMD = new RegExp(
  [
    '\\b(?:npm|yarn|pnpm|bun)\\s+(?:run\\s+)?test\\b',
    '\\bnpx\\s+(?:jest|vitest|mocha|playwright|cypress|ava)\\b',
    '\\b(?:jest|vitest|mocha|pytest|tox|phpunit|rspec)\\b',
    '\\bnode\\s+--test\\b',
    '\\bgo\\s+test\\b',
    '\\bcargo\\s+test\\b',
    '\\bdotnet\\s+test\\b',
    '\\bmvnw?\\b[^\\n]*\\b(?:test|verify|install|package)\\b',
    '\\bgradlew?\\b[^\\n]*\\b(?:test|check|build)\\b',
    '\\bmake\\s+test\\b',
  ].join('|'),
  'i',
);

export const BUILD_CMD = new RegExp(
  [
    '\\b(?:npm|yarn|pnpm|bun)\\s+(?:run\\s+)?build\\b',
    '\\b(?:vite|next|nuxt|webpack|rollup|parcel)\\s+build\\b',
    '\\btsc\\b',
    '\\bmvnw?\\b[^\\n]*\\b(?:compile|package|install|verify|test)\\b',
    '\\bgradlew?\\b[^\\n]*\\b(?:build|assemble|jar|test|check)\\b',
    '\\bgo\\s+build\\b',
    '\\bcargo\\s+build\\b',
    '\\bdotnet\\s+(?:build|publish)\\b',
    '\\bdocker\\s+(?:build|buildx|compose\\s+build)\\b',
    '\\bpython3?\\s+-m\\s+build\\b',
    'docker\\/build-push-action',
  ].join('|'),
  'i',
);

export const LINT_CMD = new RegExp(
  [
    '\\b(?:eslint|biome|oxlint|stylelint)\\b',
    '\\bprettier\\s+(?:--check|-c)\\b',
    '\\b(?:npm|yarn|pnpm|bun)\\s+(?:run\\s+)?(?:lint|format:check|check)\\b',
    '\\b(?:flake8|pylint|ruff|mypy)\\b',
    '\\bblack\\s+--check\\b',
    '\\bgolangci-lint\\b',
    '\\bcargo\\s+clippy\\b',
    '\\bcheckstyle\\b',
    '\\bspotbugs\\b',
    'super-linter',
  ].join('|'),
  'i',
);

export const SECURITY_SCAN = new RegExp(
  [
    'github\\/codeql-action',
    '\\b(?:npm|pnpm)\\s+audit\\b',
    '\\byarn\\s+(?:npm\\s+)?audit\\b',
    '\\btrivy\\b',
    '\\bsnyk\\b',
    '\\bsemgrep\\b',
    '\\bgitleaks\\b',
    '\\btrufflehog\\b',
    'dependency-review-action',
    '\\bosv-scanner\\b',
    '\\bpip-audit\\b',
    '\\bbandit\\b',
    '\\bgrype\\b',
    'dependency-check',
    'sonarsource\\/',
    'sonarqube',
    'sonarcloud',
    '\\bcargo\\s+audit\\b',
    '\\bgovulncheck\\b',
    'ossf\\/scorecard',
  ].join('|'),
  'i',
);

export const INSTALL_ANY =
  /\b(?:npm\s+(?:ci|install|i)|yarn|pnpm\s+(?:install|i)|pip3?\s+install|bundle\s+install|composer\s+install|mvnw?|gradlew?)\b/i;

// GitHub contexts that an attacker can control (PR titles, branch names, comment text, ...)
export const UNTRUSTED_CONTEXT = new RegExp(
  [
    'github\\.event\\.issue\\.(?:title|body)',
    'github\\.event\\.pull_request\\.(?:title|body|head\\.ref|head\\.label|head\\.repo\\.default_branch)',
    'github\\.event\\.(?:comment|review|review_comment)\\.body',
    'github\\.event\\.discussion\\.(?:title|body)',
    'github\\.event\\.pages(?:\\[[^\\]]*\\]|\\.\\*)\\.page_name',
    'github\\.event\\.commits(?:\\[[^\\]]*\\]|\\.\\*)\\.(?:message|author\\.(?:email|name))',
    'github\\.event\\.head_commit\\.(?:message|author\\.(?:email|name))',
    'github\\.event\\.workflow_run\\.(?:head_branch|head_commit\\.(?:message|author\\.(?:email|name)))',
    'github\\.head_ref',
  ].join('|'),
  'i',
);

// A checkout ref or repository that points at code from the pull request
export const PR_HEAD_REF =
  /github\.event\.pull_request\.(?:head|merge_commit_sha)|github\.head_ref|refs\/pull\/|github\.event\.workflow_run\.(?:head_sha|head_branch|head_repository|pull_requests)/i;

export const SECRET_PATTERNS = [
  ['AWS access key ID', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{36,}\b/],
  ['GitHub fine-grained token', /\bgithub_pat_[A-Za-z0-9_]{22,}\b/],
  ['Slack token', /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/],
  ['Private key block', /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['Stripe live key', /\bsk_live_[0-9a-zA-Z]{24,}\b/],
  ['npm token', /\bnpm_[A-Za-z0-9]{36}\b/],
];

export const SECRET_KEY =
  /(?:^|[_.-])(?:password|passwd|secret|token|api[_-]?key|apikey|private[_-]?key|access[_-]?key)(?:$|[_.-])/i;

export const PLACEHOLDER =
  /^(?:changeme|change[_-]?me|example|dummy|placeholder|your[_-]|xxx+|\*+|<.*>|test|password|secret|none|null|todo)/i;

export const REMOTE_EXEC =
  /\b(?:curl|wget)\b[^|;&\n]*\|\s*(?:sudo\s+)?(?:bash|sh|zsh)\b|\b(?:bash|sh)\s+<\(\s*(?:curl|wget)\b|\biex\b[^\n]*\b(?:iwr|irm|Invoke-WebRequest)\b/i;

export const DEPLOY_RUN =
  /\b(?:npm\s+publish|yarn\s+publish|docker\s+push|kubectl\s+(?:apply|set|rollout)|terraform\s+apply|aws\s+(?:s3\s+sync|ecs|lambda|cloudformation|elasticbeanstalk)|vercel\s+(?:deploy|--prod)|netlify\s+deploy|firebase\s+deploy|helm\s+(?:upgrade|install)|flyctl\s+deploy|fly\s+deploy|twine\s+upload|git\s+push\s+heroku)\b/i;

export const DEPLOY_USES =
  /^(?:aws-actions\/|azure\/|google-github-actions\/deploy|peaceiris\/actions-gh-pages|JamesIves\/github-pages-deploy-action|actions\/deploy-pages|amondnet\/vercel-action|superfly\/flyctl-actions|appleboy\/ssh-action|softprops\/action-gh-release|pypa\/gh-action-pypi-publish)/i;

// A job-level "if" that limits the job to pushes or specific refs
export const DEPLOY_SAFE_IF =
  /github\.ref|github\.event_name\s*==\s*['"]push['"]|github\.event_name\s*!=\s*['"]pull_request['"]/i;

// Events where anyone on the internet can make the workflow run with attacker-controlled text
export const PRIVILEGED_TRIGGERS = new Set([
  'pull_request_target',
  'workflow_run',
  'issue_comment',
  'issues',
  'pull_request_review',
  'pull_request_review_comment',
  'discussion',
  'discussion_comment',
]);

export const PR_TRIGGERS = new Set([...PRIVILEGED_TRIGGERS, 'pull_request']);

// Events that run automatically when code changes
export const AUTO_TRIGGERS = new Set([
  'push',
  'pull_request',
  'pull_request_target',
  'merge_group',
  'workflow_run',
  'workflow_call',
]);
