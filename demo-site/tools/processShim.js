import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseAst } from 'rollup/parseAst';


/******************************************************************************/


const here = path.dirname(fileURLToPath(import.meta.url));
const processShim = path.resolve(here, '../src/lib/shims/process.js');

/* Normalize path separators so module ID checks work on every platform. */
const normalizeId = value => value.split(path.sep).join('/');
const normalizedShim = normalizeId(processShim);


/******************************************************************************/


/* Create a lexical scope that records names declared in one part of the AST. */
function createScope(parent) {
  return { names: new Set(), parent };
}


/******************************************************************************/


/* Report whether a name is not declared in the current scope or any parent. */
function isFree(scope, name) {
  let current = scope;

  // Walk up the scope chain until a binding matches or we run out.
  while (current !== null) {
    if (current.names.has(name) === true) {
      return false;
    }
    current = current.parent;
  }

  return true;
}


/******************************************************************************/


/* Add every identifier introduced by a binding pattern to the scope names. */
function addPatternNames(pattern, names) {
  // Empty slots and absent patterns add nothing.
  if (pattern === null || pattern === undefined) {
    return;
  }

  if (pattern.type === 'Identifier') {
    names.add(pattern.name);
  }
  // Unwrap rest and default wrappers before recursing into nested patterns.
  else if (pattern.type === 'RestElement') {
    addPatternNames(pattern.argument, names);
  }
  else if (pattern.type === 'AssignmentPattern') {
    addPatternNames(pattern.left, names);
  }
  else if (pattern.type === 'ArrayPattern') {
    for (const item of pattern.elements) {
      addPatternNames(item, names);
    }
  }
  else if (pattern.type === 'ObjectPattern') {
    for (const property of pattern.properties) {
      if (property.type === 'RestElement') {
        addPatternNames(property.argument, names);
      }
      else {
        addPatternNames(property.value, names);
      }
    }
  }
}


/******************************************************************************/


/* Record the bindings declared by one statement in the current scope. */
function declareStatement(statement, scope) {
  if (statement === null || statement === undefined) {
    return;
  }

  // Variables introduce every name in their binding patterns.
  if (statement.type === 'VariableDeclaration') {
    for (const declarator of statement.declarations) {
      addPatternNames(declarator.id, scope.names);
    }
  }
  else if ((statement.type === 'FunctionDeclaration' || statement.type === 'ClassDeclaration') &&
           statement.id !== null) {
    scope.names.add(statement.id.name);
  }
  else if (statement.type === 'ImportDeclaration') {
    for (const specifier of statement.specifiers) {
      scope.names.add(specifier.local.name);
    }
  }
  // Exports can wrap a declaration that introduces names.
  else if (statement.type === 'ExportNamedDeclaration' && statement.declaration !== null) {
    declareStatement(statement.declaration, scope);
  }
  else if (statement.type === 'ExportDefaultDeclaration' &&
           (statement.declaration?.type === 'FunctionDeclaration' ||
            statement.declaration?.type === 'ClassDeclaration') &&
           statement.declaration.id !== null && statement.declaration.id !== undefined) {
    scope.names.add(statement.declaration.id.name);
  }
}


/******************************************************************************/


/* Record the bindings declared by a list of statements in the current scope. */
function declareStatements(statements, scope) {
  // Walk the statement list in order so export wrappers resolve the same way.
  for (const statement of statements) {
    declareStatement(statement, scope);
  }
}


/******************************************************************************/


/* Walk an AST node and return true when it contains a free reference to
 * `process`. Nested scopes and declarations are handled so shadowed names do
 * not count. */
function scan(node, scope) {
  if (node === null || node === undefined || typeof node !== 'object') {
    return false;
  }

  if (Array.isArray(node) === true) {
    for (const child of node) {
      if (scan(child, scope) === true) {
        return true;
      }
    }

    return false;
  }

  switch (node.type) {
    case 'Identifier':
      return node.name === 'process' && isFree(scope, 'process');

    case 'Program': {
      // Declare top-level bindings first so declarations are not free.
      const root = createScope(scope);
      declareStatements(node.body, root);
      return scan(node.body, root);
    }

    case 'BlockStatement':
      return scanBlock(node, scope);

    case 'VariableDeclaration':
      // Binding names declare locally; initializers may reference process.
      for (const declarator of node.declarations) {
        if (scanPattern(declarator.id, scope) === true) {
          return true;
        }
        if (declarator.init !== null && scan(declarator.init, scope) === true) {
          return true;
        }
      }
      return false;

    case 'FunctionDeclaration':
    case 'FunctionExpression':
    case 'ArrowFunctionExpression': {
      const functionScope = createScope(scope);

      // Function names and parameters belong to the function scope.
      if (node.id !== null && node.id !== undefined) {
        functionScope.names.add(node.id.name);
      }
      for (const param of node.params) {
        addPatternNames(param, functionScope.names);
      }

      // Scan parameter defaults and pattern keys before the body.
      for (const param of node.params) {
        if (scanPattern(param, functionScope) === true) {
          return true;
        }
      }

      if (node.body.type === 'BlockStatement') {
        return scanBlock(node.body, functionScope);
      }
      return scan(node.body, functionScope);
    }

    case 'ClassDeclaration':
    case 'ClassExpression': {
      const classScope = createScope(scope);

      // The class name is visible in its own heritage and body.
      if (node.id !== null && node.id !== undefined) {
        classScope.names.add(node.id.name);
      }
      if (node.superClass !== null && scan(node.superClass, classScope) === true) {
        return true;
      }
      for (const element of node.body.body) {
        if (element.type === 'MethodDefinition' || element.type === 'PropertyDefinition') {
          if (element.computed === true && scan(element.key, classScope) === true) {
            return true;
          }
          if (element.value !== null && element.value !== undefined &&
              scan(element.value, classScope) === true) {
            return true;
          }
        }
        else if (element.type === 'StaticBlock') {
          // Static blocks get their own lexical scope.
          const blockScope = createScope(classScope);
          declareStatements(element.body, blockScope);
          if (scan(element.body, blockScope) === true) {
            return true;
          }
        }
      }

      return false;
    }

    case 'ForStatement': {
      // Loop declarations are scoped to the header and body.
      const loopScope = createScope(scope);
      if (node.init !== null && node.init !== undefined) {
        declareStatement(node.init, loopScope);
        if (scan(node.init, loopScope) === true) {
          return true;
        }
      }

      if (node.test !== null && scan(node.test, loopScope) === true) {
        return true;
      }

      if (node.update !== null && scan(node.update, loopScope) === true) {
        return true;
      }

      return node.body !== null && scan(node.body, loopScope) === true;
    }

    case 'ForInStatement':
    case 'ForOfStatement': {
      const loopScope = createScope(scope);

      declareStatement(node.left, loopScope);

      if (scan(node.left, loopScope) === true) {
        return true;
      }

      if (scan(node.right, loopScope) === true) {
        return true;
      }

      return node.body !== null && scan(node.body, loopScope) === true;
    }

    case 'CatchClause': {
      const catchScope = createScope(scope);

      // The catch parameter is local to the catch body.
      if (node.param !== null && node.param !== undefined) {
        addPatternNames(node.param, catchScope.names);
        if (scanPattern(node.param, catchScope) === true) {
          return true;
        }
      }

      return node.body !== null && scan(node.body, catchScope) === true;
    }

    case 'MemberExpression':
      if (scan(node.object, scope) === true) {
        return true;
      }

      return node.computed === true && scan(node.property, scope) === true;

    case 'Property':
      if (node.computed === true && scan(node.key, scope) === true) {
        return true;
      }

      return scan(node.value, scope) === true;

    case 'MethodDefinition':
    case 'PropertyDefinition':
      if (node.computed === true && scan(node.key, scope) === true) {
        return true;
      }

      return node.value !== null && node.value !== undefined && scan(node.value, scope) === true;

    case 'AssignmentExpression':
      if (node.left.type === 'Identifier' || node.left.type === 'MemberExpression') {
        if (scan(node.left, scope) === true) {
          return true;
        }
      }
      // A destructuring target can contain computed keys or defaults.
      else if (scanPattern(node.left, scope) === true) {
        return true;
      }

      return scan(node.right, scope) === true;

    case 'LabeledStatement':
      return scan(node.body, scope);

    case 'BreakStatement':
    case 'ContinueStatement':
      return false;

    case 'ImportDeclaration':
    case 'ExportAllDeclaration':
      return false;

    case 'ExportNamedDeclaration':
      if (node.declaration !== null && node.declaration !== undefined &&
          scan(node.declaration, scope) === true) {
        return true;
      }

      // Export specifiers reference existing bindings without declaring them.
      for (const specifier of node.specifiers) {
        if (specifier.local.name === 'process' && isFree(scope, 'process') === true) {
          return true;
        }
      }

      return false;

    case 'ExportDefaultDeclaration':
      return scan(node.declaration, scope);

    case 'ObjectPattern':
    case 'ArrayPattern':
    case 'RestElement':
    case 'AssignmentPattern':
      return scanPattern(node, scope);

    default:
      return scanChildren(node, scope);
  }
}


/******************************************************************************/


/* Visit the child nodes of an unhandled AST node, skipping location
 * metadata. */
function scanChildren(node, scope) {
  // Walk array and object children, stopping at the first match.
  for (const [key, value] of Object.entries(node)) {
    if (key === 'type' || key === 'start' || key === 'end' || key === 'loc' || key === 'range') {
      continue;
    }

    if (Array.isArray(value) === true) {
      for (const child of value) {
        if (child !== null && typeof child === 'object' && typeof child.type === 'string' &&
            scan(child, scope) === true) {
          return true;
        }
      }
    }
    else if (value !== null && typeof value === 'object' && typeof value.type === 'string' &&
             scan(value, scope) === true) {
      return true;
    }
  }

  return false;
}


/******************************************************************************/


/* Scan a block in a new scope after declaring the bindings in that block. */
function scanBlock(node, parentScope) {
  const scope = createScope(parentScope);

  // Declare block locals before scanning so their references are not free.
  declareStatements(node.body, scope);
  return scan(node.body, scope);
}


/******************************************************************************/


/* Scan a binding pattern for computed keys and default values that reference
 * `process`. Binding identifiers themselves are not references. */
function scanPattern(pattern, scope) {
  if (pattern === null || pattern === undefined) {
    return false;
  }

  switch (pattern.type) {
    case 'Identifier':
      return false;

    case 'AssignmentPattern':
      return scanPattern(pattern.left, scope) === true || scan(pattern.right, scope) === true;

    case 'RestElement':
      return scanPattern(pattern.argument, scope);

    case 'ArrayPattern':
      for (const item of pattern.elements) {
        if (scanPattern(item, scope) === true) {
          return true;
        }
      }
      return false;

    case 'ObjectPattern':
      // Rest entries recurse; other properties can have keys and defaults.
      for (const property of pattern.properties) {
        if (property.type === 'RestElement') {
          if (scanPattern(property.argument, scope) === true) {
            return true;
          }
        }
        else {
          if (property.computed === true && scan(property.key, scope) === true) {
            return true;
          }
          if (scanPattern(property.value, scope) === true) {
            return true;
          }
        }
      }
      return false;

    case 'MemberExpression':
      return scan(pattern, scope);

    default:
      return false;
  }
}


/******************************************************************************/


/* Parse source code and report whether it has a free reference to `process`. */
function referencesProcess(code) {
  const ast = parseAst(code);
  const root = createScope(null);

  // Seed the root scope with top-level declarations before scanning.
  declareStatements(ast.body, root);

  return scan(ast.body, root);
}


/******************************************************************************/


/* Create the Rollup plugin that imports the shared browser process shim at the
 * top of matching library modules which reference free `process`. */
export function sharedProcessShim(repositoryLib) {
  // Normalize the library root once so transform compares normalized IDs.
  const normalizedLib = `${normalizeId(repositoryLib)}/`;

  return {
    name: 'shared-process-shim',

    // Inject the process shim import when a library module has a free reference
    // to `process`; leave the shim itself and all other modules alone.
    transform(code, id) {
      const normalized = normalizeId(id);

      // Skip the shim itself, other trees, and modules with no free process.
      if (normalized === normalizedShim ||
          normalized.startsWith(normalizedLib) === false ||
          referencesProcess(code) === false) {
        return null;
      }

      // Import the browser shim under the process name expected by the source.
      return {
        code: `import { browserProcess as process } from ${JSON.stringify(processShim)};\n${code}`,
        map: null,
      };
    },
  };
}


/******************************************************************************/
