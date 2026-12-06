const IGNORED_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', 'out', 'coverage', '.next', '.nuxt',
  'vendor', '__pycache__', '.venv', 'venv', 'target', '.idea', '.vscode',
  '.cache', '.turbo', 'bower_components',
]);
// Note: '.github' is deliberately NOT ignored, because Module 3 needs .github/workflows

const LOCKFILES = new Set([
  'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'npm-shrinkwrap.json',
  'composer.lock', 'Gemfile.lock', 'poetry.lock', 'Cargo.lock',
]);

const LANGUAGE_BY_EXT = {
  js: 'JavaScript', jsx: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript',
  ts: 'TypeScript', tsx: 'TypeScript', mts: 'TypeScript', cts: 'TypeScript',
  json: 'JSON', yml: 'YAML', yaml: 'YAML', md: 'Markdown',
  html: 'HTML', css: 'CSS', scss: 'SCSS',
  py: 'Python', java: 'Java', go: 'Go', rs: 'Rust', sh: 'Shell', sql: 'SQL', toml: 'TOML',
};

const LANGUAGE_BY_FILENAME = { Dockerfile: 'Dockerfile' };

export const MAX_FILE_SIZE = 500 * 1024; // 500 KB

/**
 * Decide whether a file should be kept.
 * Returns { keep: true, language, extension } or { keep: false, reason }.
 * Pure function: same input, same output, no I/O. That makes it easy to test.
 */
export function classifyFile(path, size = 0) {
  const parts = path.split('/');
  const filename = parts[parts.length - 1];

  if (parts.slice(0, -1).some((dir) => IGNORED_DIRS.has(dir))) {
    return { keep: false, reason: 'ignored_directory' };
  }
  if (LOCKFILES.has(filename)) {
    return { keep: false, reason: 'lockfile' };
  }
  if (/\.min\.(js|css)$/.test(filename) || filename.endsWith('.map') || filename.endsWith('.d.ts')) {
    return { keep: false, reason: 'generated_file' };
  }
  if (size > MAX_FILE_SIZE) {
    return { keep: false, reason: 'too_large' };
  }

  const dot = filename.lastIndexOf('.');
  const extension = dot > 0 ? filename.slice(dot + 1).toLowerCase() : '';
  const language = LANGUAGE_BY_FILENAME[filename] ?? LANGUAGE_BY_EXT[extension];

  if (!language) {
    return { keep: false, reason: 'unsupported_type' };
  }
  return { keep: true, language, extension };
}