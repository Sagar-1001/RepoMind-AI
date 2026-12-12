import { posix } from 'node:path';
import { LineCounter, isMap, isScalar, isSeq, parseDocument } from 'yaml';
import { MAX_WORKFLOW_BYTES } from './cicd.constants.js';

// Pure parsing helpers. Workflow files are only ever read as text, never executed.

export const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export function invalidWorkflow(path, sha, line, message) {
  return { path, sha, ok: false, error: { line, message }, data: null, name: null, triggers: [], source: '' };
}

// Returns a clean relative directory ('.' for the root), or null when it is unknown or unsafe
export function normalizeDir(value) {
  if (typeof value !== 'string' || value.includes('$')) return null;
  const n = posix.normalize(value.trim() || '.').replace(/\/+$/, '');
  if (n === '' || n === '.') return '.';
  if (n.startsWith('..') || n.startsWith('/')) return null;
  return n;
}

const joinDir = (base, rel) => normalizeDir(posix.join(base, rel));

function triggersOf(on) {
  if (typeof on === 'string') return [on];
  if (Array.isArray(on)) return on.filter((t) => typeof t === 'string');
  if (isObj(on)) return Object.keys(on);
  return [];
}

const cleanMessage = (message) =>
  String(message)
    .split('\n')[0]
    .replace(/\s+at line \d+, column \d+:?\s*$/, '')
    .slice(0, 200);

// Finds source lines for keys, using the yaml package's node offsets and a LineCounter
function makeLocator(doc, lineCounter) {
  const lineAt = (offset) => (typeof offset === 'number' ? lineCounter.linePos(offset).line : 1);

  function walk(keys) {
    let node = doc.contents;
    let keyOffset = null;
    for (const key of keys) {
      if (isMap(node)) {
        const pair = node.items.find((p) => isScalar(p.key) && String(p.key.value) === String(key));
        if (!pair) return { node: null, keyOffset };
        keyOffset = pair.key.range?.[0] ?? keyOffset;
        node = pair.value;
      } else if (isSeq(node)) {
        const item = node.items[Number(key)];
        if (item === undefined) return { node: null, keyOffset };
        node = item;
        keyOffset = item?.range?.[0] ?? keyOffset;
      } else {
        return { node: null, keyOffset };
      }
    }
    return { node, keyOffset };
  }

  // Line of the deepest key that exists on this path
  const locate = (keys) => lineAt(walk(keys).keyOffset);

  // Line of the command inside a (possibly multi-line) "run" value
  const locateRun = (keys, needle) => {
    const { node, keyOffset } = walk([...keys, 'run']);
    if (isScalar(node) && (node.type === 'BLOCK_LITERAL' || node.type === 'BLOCK_FOLDED')) {
      const index = String(node.value)
        .split('\n')
        .findIndex((l) => l.includes(needle));
      return lineAt(node.range?.[0] ?? keyOffset) + 1 + Math.max(0, index);
    }
    return lineAt(keyOffset);
  };

  return { locate, locateRun };
}

export function parseWorkflow(source, path, sha = null) {
  if (typeof source !== 'string' || source.length > MAX_WORKFLOW_BYTES) {
    return invalidWorkflow(path, sha, 1, 'This file is missing or too large to check');
  }

  const lineCounter = new LineCounter();
  let doc;
  try {
    doc = parseDocument(source, { lineCounter });
  } catch {
    return invalidWorkflow(path, sha, 1, 'Could not parse this file');
  }
  if (doc.errors.length > 0) {
    const e = doc.errors[0];
    return invalidWorkflow(path, sha, e.linePos?.[0]?.line ?? 1, cleanMessage(e.message));
  }

  let data;
  try {
    data = doc.toJS(); // yaml limits alias expansion by default, which blocks "billion laughs" files
  } catch {
    return invalidWorkflow(path, sha, 1, 'Could not read this file (too many YAML aliases?)');
  }
  if (!isObj(data)) {
    return invalidWorkflow(path, sha, 1, 'A workflow must be a YAML mapping with "on" and "jobs"');
  }

  const { locate, locateRun } = makeLocator(doc, lineCounter);
  return {
    path,
    sha,
    ok: true,
    error: null,
    data,
    source,
    name: typeof data.name === 'string' ? data.name : null,
    triggers: triggersOf(data.on), // yaml uses YAML 1.2, so the key "on" stays a string
    locate,
    locateRun,
  };
}

export const jobsOf = (wf) =>
  isObj(wf.data.jobs) ? Object.entries(wf.data.jobs).filter(([, job]) => isObj(job)) : [];

export function* eachStep(wf) {
  for (const [jobId, job] of jobsOf(wf)) {
    if (!Array.isArray(job.steps)) continue;
    for (let index = 0; index < job.steps.length; index += 1) {
      const step = job.steps[index];
      if (isObj(step)) yield { wf, jobId, job, index, step, keys: ['jobs', jobId, 'steps', index] };
    }
  }
}

function baseDir(wf, job, step) {
  const raw =
    step['working-directory'] ??
    job.defaults?.run?.['working-directory'] ??
    wf.data.defaults?.run?.['working-directory'];
  if (raw === undefined || raw === null) return '.';
  return normalizeDir(raw);
}

const splitCommands = (run) =>
  String(run)
    .split(/\r?\n|&&|;|\|\|/)
    .map((c) => c.trim())
    .filter((c) => c && !c.startsWith('#'));

// Every shell command in the workflow, with the directory it runs in (null = unknown)
export function* iterCommands(wf) {
  for (const s of eachStep(wf)) {
    if (typeof s.step.run !== 'string') continue;
    let cwd = baseDir(wf, s.job, s.step);
    for (const cmd of splitCommands(s.step.run)) {
      const cd = /^cd\s+("?)([^\s"]+)\1\s*$/.exec(cmd);
      if (cd) {
        cwd = cwd === null ? null : joinDir(cwd, cd[2]);
        continue;
      }
      const prefix = /--prefix[=\s]+("?)([^\s"]+)\1/.exec(cmd);
      const effective = prefix && cwd !== null ? joinDir(cwd, prefix[2]) : cwd;
      yield { ...s, cmd, cwd: effective, line: wf.locateRun(s.keys, cmd) };
    }
  }
}

// Every "uses:" (actions and reusable workflows), with its "with:" inputs
export function* iterUses(wf) {
  for (const [jobId, job] of jobsOf(wf)) {
    if (typeof job.uses === 'string') {
      yield {
        wf,
        jobId,
        job,
        step: null,
        keys: ['jobs', jobId],
        uses: job.uses,
        with: isObj(job.with) ? job.with : {},
        line: wf.locate(['jobs', jobId, 'uses']),
      };
    }
  }
  for (const s of eachStep(wf)) {
    if (typeof s.step.uses === 'string') {
      yield {
        ...s,
        uses: s.step.uses,
        with: isObj(s.step.with) ? s.step.with : {},
        line: wf.locate([...s.keys, 'uses']),
      };
    }
  }
}

export function parseUses(uses) {
  if (uses.startsWith('./')) return { kind: 'local', raw: uses };
  if (uses.startsWith('docker://')) return { kind: 'docker', raw: uses };
  const at = uses.lastIndexOf('@');
  if (at <= 0) return { kind: 'unversioned', raw: uses };
  const name = uses.slice(0, at);
  const ref = uses.slice(at + 1);
  return {
    kind: 'remote',
    raw: uses,
    name,
    owner: name.split('/')[0].toLowerCase(),
    ref,
    sha: /^[0-9a-f]{40}$/i.test(ref),
    branchLike: /^(?:main|master|develop|dev|trunk|head|latest|stable)$/i.test(ref),
  };
}

const YARN_BUILTINS = new Set([
  'install',
  'add',
  'remove',
  'audit',
  'cache',
  'config',
  'dlx',
  'init',
  'link',
  'publish',
  'upgrade',
  'global',
  'info',
  'list',
  'pack',
  'set',
  'workspace',
  'workspaces',
  'why',
  'version',
  'up',
  'npm',
  'plugin',
  'node',
  'exec',
  'bin',
  'create',
  'explain',
  'run',
  'unplug',
  'constraints',
  'rebuild',
  'patch',
  'patch-commit',
]);

// "npm run build" -> "build", "npm test" -> "test", "yarn lint" -> "lint". Anything else -> null.
export function scriptRef(cmd) {
  const c = cmd
    .replace(/--prefix[=\s]+\S+/g, ' ')
    .replace(/\s--?[a-z][\w-]*(?:=\S+)?/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  let m = /^(?:npm|pnpm|bun)\s+(?:run|run-script)\s+([\w:.-]+)/.exec(c);
  if (m) return m[1];
  if (/^(?:npm|pnpm|yarn|bun)\s+test\b/.test(c)) return 'test';
  m = /^yarn\s+(?:run\s+)?([\w:.-]+)/.exec(c);
  if (m && !YARN_BUILTINS.has(m[1])) return m[1];
  return null;
}
