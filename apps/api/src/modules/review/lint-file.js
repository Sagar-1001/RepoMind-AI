import { Linter } from 'eslint';
import { buildConfig, RULE_CATEGORY } from './lint-config.js';
import { MAX_FINDINGS_PER_FILE } from './review.constants.js';

const linter = new Linter({ configType: 'flat' });
const CONFIGS = { module: buildConfig('module'), commonjs: buildConfig('commonjs') };

// Real repo paths such as "pages/[id].js" contain glob characters that confuse ESLint's
// file matching, so ESLint only ever sees a fixed fake name. We keep the real path ourselves.
const virtualName = (path) => (/\.jsx$/i.test(path) ? 'file.jsx' : 'file.js');

const run = (code, sourceType, filename) => linter.verify(code, CONFIGS[sourceType], filename);

function toFinding(m) {
  if (m.fatal) {
    // Might be valid code our parser doesn't support (Flow, decorators, TypeScript in .js),
    // so this is a warning and not an error.
    const reason = String(m.message ?? '').replace(/^Parsing error:\s*/i, '').slice(0, 200);
    return {
      ruleId: 'parse-error',
      severity: 'warning',
      category: 'quality',
      line: m.line ?? 1,
      column: m.column ?? 1,
      endLine: m.endLine ?? m.line ?? 1,
      endColumn: m.endColumn ?? m.column ?? 1,
      message: `Could not parse this file: ${reason}`,
    };
  }
  // Notices about ignored inline directives have no rule id, and they are not findings
  if (!m.ruleId || !Object.hasOwn(RULE_CATEGORY, m.ruleId)) return null;
  return {
    ruleId: m.ruleId,
    severity: m.severity === 2 ? 'error' : 'warning',
    category: RULE_CATEGORY[m.ruleId],
    line: m.line ?? 1,
    column: m.column ?? 1,
    endLine: m.endLine ?? m.line ?? 1,
    endColumn: m.endColumn ?? m.column ?? 1,
    message: String(m.message ?? '').slice(0, 300),
  };
}

// Pure function: text in, findings out. The code is never executed or imported.
export function lintSource(code, path) {
  const filename = virtualName(path);
  const first = /\.cjs$/i.test(path) ? 'commonjs' : 'module';

  let messages = run(code, first, filename);
  // Many Node repos use CommonJS-only syntax (such as top-level return), so retry before giving up
  if (first === 'module' && messages.some((m) => m.fatal)) {
    messages = run(code, 'commonjs', filename);
  }

  return messages.map(toFinding).filter(Boolean).slice(0, MAX_FINDINGS_PER_FILE);
}