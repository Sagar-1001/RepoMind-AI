import globals from 'globals';

// This is OUR rule set. We never read the repository's own ESLint config or plugins,
// because loading them would execute code written by someone else on our server.

// Some versions of the globals package had keys with stray whitespace, which ESLint rejects
const clean = (g = {}) => Object.fromEntries(Object.entries(g).map(([k, v]) => [k.trim(), v]));

// Repos mix browser, Node and test code. Allowing all of them avoids a flood of fake "undefined" errors.
const ALLOWED_GLOBALS = {
  ...clean(globals.node),
  ...clean(globals.browser),
  ...clean(globals.jest),
  ...clean(globals.mocha),
};

const R = (severity, category, ...options) => ({ severity, category, options });

// rule id -> how serious it is and what kind of problem it is
export const RULES = {
  // Probable bugs (errors)
  'no-undef': R('error', 'bug'),
  'no-dupe-keys': R('error', 'bug'),
  'no-dupe-args': R('error', 'bug'),
  'no-dupe-class-members': R('error', 'bug'),
  'no-dupe-else-if': R('error', 'bug'),
  'no-duplicate-case': R('error', 'bug'),
  'no-unreachable': R('error', 'bug'),
  'no-const-assign': R('error', 'bug'),
  'no-func-assign': R('error', 'bug'),
  'no-class-assign': R('error', 'bug'),
  'no-import-assign': R('error', 'bug'),
  'no-self-assign': R('error', 'bug'),
  'no-ex-assign': R('error', 'bug'),
  'no-redeclare': R('error', 'bug'),
  'no-unsafe-negation': R('error', 'bug'),
  'no-unsafe-finally': R('error', 'bug'),
  'no-unsafe-optional-chaining': R('error', 'bug'),
  'no-sparse-arrays': R('error', 'bug'),
  'no-empty-pattern': R('error', 'bug'),
  'no-empty-character-class': R('error', 'bug'),
  'no-invalid-regexp': R('error', 'bug'),
  'no-misleading-character-class': R('error', 'bug'),
  'no-obj-calls': R('error', 'bug'),
  'no-this-before-super': R('error', 'bug'),
  'constructor-super': R('error', 'bug'),
  'no-delete-var': R('error', 'bug'),
  'no-global-assign': R('error', 'bug'),
  'no-shadow-restricted-names': R('error', 'bug'),
  'no-cond-assign': R('error', 'bug'),
  'no-async-promise-executor': R('error', 'bug'),
  'no-loss-of-precision': R('error', 'bug'),
  'no-compare-neg-zero': R('error', 'bug'),
  'use-isnan': R('error', 'bug'),
  'valid-typeof': R('error', 'bug'),
  'getter-return': R('error', 'bug'),
  'no-setter-return': R('error', 'bug'),
  'require-yield': R('error', 'bug'),
  'for-direction': R('error', 'bug'),
  'no-with': R('error', 'bug'),

  // Security-sensitive patterns
  'no-eval': R('error', 'security'),
  'no-implied-eval': R('error', 'security'),
  'no-new-func': R('error', 'security'),
  'no-script-url': R('warn', 'security'),

  // Code quality (warnings)
  'no-unused-vars': R('warn', 'quality', { args: 'after-used', caughtErrors: 'none', ignoreRestSiblings: true }),
  eqeqeq: R('warn', 'quality', 'always', { null: 'ignore' }),
  'no-debugger': R('warn', 'quality'),
  'no-fallthrough': R('warn', 'quality'),
  'no-prototype-builtins': R('warn', 'quality'),
  'no-empty': R('warn', 'quality'),
  'no-extra-boolean-cast': R('warn', 'quality'),
  'no-useless-catch': R('warn', 'quality'),
  'no-useless-escape': R('warn', 'quality'),
  'no-unreachable-loop': R('warn', 'quality'),
  'no-unused-private-class-members': R('warn', 'quality'),
  'no-unused-labels': R('warn', 'quality'),
  'no-case-declarations': R('warn', 'quality'),
  'no-control-regex': R('warn', 'quality'),
  'no-regex-spaces': R('warn', 'quality'),
  'no-constant-condition': R('warn', 'quality'),
  'no-throw-literal': R('warn', 'quality'),
};

export const RULE_CATEGORY = Object.fromEntries(Object.entries(RULES).map(([id, r]) => [id, r.category]));

const ESLINT_RULES = Object.fromEntries(
  Object.entries(RULES).map(([id, r]) => [id, [r.severity, ...r.options]]),
);

// sourceType is 'module' (import/export) or 'commonjs' (require, top-level return)
export function buildConfig(sourceType) {
  return [
    {
      files: ['**/*.js', '**/*.jsx', '**/*.mjs', '**/*.cjs'],
      languageOptions: {
        ecmaVersion: 'latest',
        sourceType,
        globals: ALLOWED_GLOBALS,
        parserOptions: { ecmaFeatures: { jsx: true } },
      },
      linterOptions: {
        noInlineConfig: true, // code can't switch our rules off with /* eslint-disable */
        reportUnusedDisableDirectives: 'off',
      },
      rules: ESLINT_RULES,
    },
  ];
}