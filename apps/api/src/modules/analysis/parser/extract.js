const HTTP_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'all', 'use']);
// Receivers that very likely are an Express app/router. Anything else is "low" confidence.
const LIKELY_ROUTER = /^(app|router|server|routes?|\w*router|\w*app)$/i;
// Older grammar versions call function expressions "function", newer ones "function_expression"
const FUNCTION_VALUE_TYPES = new Set(['arrow_function', 'function_expression', 'function', 'generator_function']);
const MAX_AST_DEPTH = 400; // guard against hostile deeply nested files (stack overflow)

const startLine = (n) => n.startPosition.row + 1; // tree-sitter rows are 0-based
const endLine = (n) => n.endPosition.row + 1;
const hasChildOfType = (n, type) => n.children.some((c) => c.type === type);
const clip = (s, max = 200) => (s.length > max ? `${s.slice(0, max)}...` : s);

function stringValue(node) {
  if (!node) return null;
  if (node.type === 'string') return node.text.slice(1, -1);
  if (node.type === 'template_string' && !node.text.includes('${')) return node.text.slice(1, -1);
  return null; // dynamic value, cannot be known statically
}

function paramsOf(node) {
  const p = node.childForFieldName('parameters') ?? node.childForFieldName('parameter');
  return p ? clip(p.text) : '';
}

function importSpecifiers(node) {
  const clause = node.namedChildren.find((c) => c.type === 'import_clause');
  if (!clause) return [];
  const names = [];
  for (const c of clause.namedChildren) {
    if (c.type === 'identifier') names.push('default');
    else if (c.type === 'namespace_import') names.push('*');
    else if (c.type === 'named_imports') {
      for (const s of c.namedChildren) {
        if (s.type === 'import_specifier') names.push(s.childForFieldName('name')?.text ?? s.text);
      }
    }
  }
  return names;
}

function requireSpecifiers(call) {
  const parent = call.parent;
  if (parent?.type !== 'variable_declarator') return [];
  const name = parent.childForFieldName('name');
  if (!name) return [];
  if (name.type === 'identifier') return [name.text];
  if (name.type === 'object_pattern') {
    const out = [];
    for (const p of name.namedChildren) {
      if (p.type === 'shorthand_property_identifier_pattern') out.push(p.text);
      else if (p.type === 'pair_pattern') {
        const key = p.childForFieldName('key')?.text;
        if (key) out.push(key);
      }
    }
    return out;
  }
  return [];
}

function clauseNames(clause, which) {
  const out = [];
  for (const s of clause.namedChildren) {
    if (s.type !== 'export_specifier') continue;
    const name = s.childForFieldName('name')?.text;
    const alias = s.childForFieldName('alias')?.text;
    const value = which === 'exported' ? (alias ?? name) : name;
    if (value) out.push(value);
  }
  return out;
}

function declaredNames(decl) {
  if (decl.type === 'lexical_declaration' || decl.type === 'variable_declaration') {
    return decl.namedChildren
      .filter((d) => d.type === 'variable_declarator')
      .map((d) => d.childForFieldName('name'))
      .filter((n) => n?.type === 'identifier')
      .map((n) => n.text);
  }
  const n = decl.childForFieldName('name'); // functions, classes, interfaces, types, enums
  return n ? [n.text] : [];
}

/**
 * Walks a tree-sitter syntax tree and returns plain data (no tree nodes),
 * so the tree can be freed right after.
 */
export function extractSymbols(root) {
  const out = { imports: [], exports: [], functions: [], classes: [], routes: [], depthLimited: false };

  function addFunction(node, name, kind, exported, rangeNode = node) {
    out.functions.push({
      name: name ?? '<anonymous>',
      kind,
      className: null,
      startLine: startLine(rangeNode),
      endLine: endLine(rangeNode),
      exported,
      isAsync: hasChildOfType(node, 'async'),
      isStatic: false,
      params: paramsOf(node),
    });
  }

  function addClass(node, exported) {
    const name = node.childForFieldName('name')?.text ?? '<anonymous>';
    const heritage = node.namedChildren.find((c) => c.type === 'class_heritage');
    const superClass = heritage ? clip(heritage.text.replace(/^extends\s+/, '').trim(), 100) : null;
    const methods = [];

    for (const m of node.childForFieldName('body')?.namedChildren ?? []) {
      if (m.type !== 'method_definition') continue;
      const methodName = m.childForFieldName('name')?.text ?? '<computed>';
      methods.push(methodName);
      out.functions.push({
        name: methodName,
        kind: methodName === 'constructor' ? 'constructor' : 'method',
        className: name,
        startLine: startLine(m),
        endLine: endLine(m),
        exported: false,
        isAsync: hasChildOfType(m, 'async'),
        isStatic: hasChildOfType(m, 'static'),
        params: paramsOf(m),
      });
    }
    out.classes.push({ name, superClass, startLine: startLine(node), endLine: endLine(node), exported, methods });
  }

  function handleCall(node) {
    const callee = node.childForFieldName('function');
    if (!callee) return;
    const args = node.childForFieldName('arguments')?.namedChildren ?? [];
    const line = startLine(node);

    if (callee.type === 'import') {
      const source = stringValue(args[0]);
      if (source !== null) out.imports.push({ source, kind: 'dynamic', specifiers: [], line });
      return;
    }
    if (callee.type === 'identifier' && callee.text === 'require') {
      const source = stringValue(args[0]);
      if (source !== null) out.imports.push({ source, kind: 'require', specifiers: requireSpecifiers(node), line });
      return;
    }
    if (callee.type === 'member_expression') {
      const object = callee.childForFieldName('object');
      const property = callee.childForFieldName('property');
      if (!object || !property || !HTTP_METHODS.has(property.text)) return;

      const path = stringValue(args[0]);
      // Real route paths start with "/" (or are "*"). This removes map.get('key') and res.get('Content-Type')
      if (path === null || !(path.startsWith('/') || path === '*')) return;

      let receiver = '';
      if (object.type === 'identifier') receiver = object.text;
      else if (object.type === 'member_expression') receiver = object.childForFieldName('property')?.text ?? '';

      let handler = null;
      if (args.length >= 2) {
        const last = args[args.length - 1];
        handler = FUNCTION_VALUE_TYPES.has(last.type) ? '<inline>' : clip(last.text, 100);
      }
      out.routes.push({
        method: property.text.toUpperCase(),
        path,
        handler,
        receiver,
        line,
        // "high" = receiver looks like an Express app/router. "low" = could be axios.get('/x') etc.
        confidence: LIKELY_ROUTER.test(receiver) ? 'high' : 'low',
      });
    }
  }

  function handleAssignment(node, fnDepth) {
    const left = node.childForFieldName('left');
    const right = node.childForFieldName('right');
    if (!left || left.type !== 'member_expression') return;
    const target = left.text;
    const line = startLine(node);

    if (target === 'module.exports') {
      if (right?.type === 'object') {
        for (const p of right.namedChildren) {
          if (p.type === 'shorthand_property_identifier') {
            out.exports.push({ name: p.text, kind: 'commonjs', line });
          } else if (p.type === 'pair') {
            const key = p.childForFieldName('key')?.text;
            if (key) out.exports.push({ name: key, kind: 'commonjs', line });
          }
        }
      } else {
        out.exports.push({ name: right?.type === 'identifier' ? right.text : 'default', kind: 'commonjs', line });
      }
      return;
    }
    const m = target.match(/^(?:module\.)?exports\.([A-Za-z_$][\w$]*)$/);
    if (m) {
      out.exports.push({ name: m[1], kind: 'commonjs', line });
      if (fnDepth === 0 && right && FUNCTION_VALUE_TYPES.has(right.type)) {
        addFunction(right, m[1], right.type === 'arrow_function' ? 'arrow' : 'function', true, node);
      }
    }
  }

  function handleExport(node, fnDepth, astDepth) {
    const source = stringValue(node.childForFieldName('source'));
    const declaration = node.childForFieldName('declaration');
    const value = node.childForFieldName('value');
    const clause = node.namedChildren.find((c) => c.type === 'export_clause');
    const isDefault = hasChildOfType(node, 'default');
    const line = startLine(node);

    if (source !== null) {
      // export { a } from './x'   or   export * from './x'  (also a dependency edge)
      out.imports.push({ source, kind: 'reexport', specifiers: clause ? clauseNames(clause, 'name') : ['*'], line });
      if (clause) for (const n of clauseNames(clause, 'exported')) out.exports.push({ name: n, kind: 'reexport', line });
      else out.exports.push({ name: '*', kind: 'reexport', line });
      return;
    }
    if (clause) {
      for (const n of clauseNames(clause, 'exported')) out.exports.push({ name: n, kind: 'named', line });
      return;
    }
    if (declaration) {
      const names = declaredNames(declaration);
      if (isDefault) out.exports.push({ name: names[0] ?? 'default', kind: 'default', line });
      else for (const n of names) out.exports.push({ name: n, kind: 'named', line });
      visit(declaration, fnDepth, true, astDepth + 1); // records the function/class with exported = true
      return;
    }
    if (value) {
      out.exports.push({ name: value.type === 'identifier' ? value.text : 'default', kind: 'default', line });
      if (fnDepth === 0 && FUNCTION_VALUE_TYPES.has(value.type)) {
        addFunction(value, value.childForFieldName('name')?.text ?? 'default', 'function', true, node);
      }
      visit(value, fnDepth, false, astDepth + 1);
    }
  }

  function visitChildren(node, fnDepth, astDepth) {
    for (const child of node.namedChildren) visit(child, fnDepth, false, astDepth + 1);
  }

  // fnDepth  = how many functions we are nested in (we only record top-level definitions)
  // astDepth = recursion guard
  function visit(node, fnDepth, exported, astDepth) {
    if (astDepth > MAX_AST_DEPTH) {
      out.depthLimited = true;
      return;
    }

    switch (node.type) {
      case 'import_statement': {
        const source = stringValue(node.childForFieldName('source'));
        if (source !== null) {
          out.imports.push({ source, kind: 'import', specifiers: importSpecifiers(node), line: startLine(node) });
        }
        return;
      }
      case 'export_statement':
        handleExport(node, fnDepth, astDepth);
        return;

      case 'function_declaration':
      case 'generator_function_declaration':
        if (fnDepth === 0) addFunction(node, node.childForFieldName('name')?.text, 'function', exported);
        visitChildren(node, fnDepth + 1, astDepth);
        return;

      case 'class_declaration':
      case 'abstract_class_declaration':
        if (fnDepth === 0) addClass(node, exported);
        visitChildren(node, fnDepth + 1, astDepth);
        return;

      case 'lexical_declaration':
      case 'variable_declaration':
        for (const d of node.namedChildren) {
          if (d.type !== 'variable_declarator' || fnDepth !== 0) continue;
          const nameNode = d.childForFieldName('name');
          const val = d.childForFieldName('value');
          if (nameNode?.type === 'identifier' && val && FUNCTION_VALUE_TYPES.has(val.type)) {
            addFunction(val, nameNode.text, val.type === 'arrow_function' ? 'arrow' : 'function', exported, node);
          }
        }
        visitChildren(node, fnDepth, astDepth); // still look for require() calls inside
        return;

      case 'call_expression':
        handleCall(node);
        visitChildren(node, fnDepth, astDepth);
        return;

      case 'assignment_expression':
        handleAssignment(node, fnDepth);
        visitChildren(node, fnDepth, astDepth);
        return;

      default: {
        const isFunctionLike = FUNCTION_VALUE_TYPES.has(node.type) || node.type === 'method_definition';
        visitChildren(node, isFunctionLike ? fnDepth + 1 : fnDepth, astDepth);
      }
    }
  }

  visit(root, 0, false, 0);
  return out;
}