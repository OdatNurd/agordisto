import js from '@eslint/js';
import stylistic from '@stylistic/eslint-plugin';
import globals from 'globals';


/******************************************************************************/


/* A simple set of linter rules boosted from the root and with some svelte
 * tacked in. */
export default [
  js.configs.recommended,

  {
    languageOptions: {
      globals: { ...globals.node },
    },
  },

  {
    plugins: { '@stylistic': stylistic },
    rules: {
      // Semicolons are required, because I am a dick.
      '@stylistic/semi': ['error', 'always'],

      // A trailing comma belongs on the last item only when the closing bracket
      // is on its own line; single-line lists stay compact.
      '@stylistic/comma-dangle': ['error', {
        arrays: 'always-multiline',
        objects: 'always-multiline',
        imports: 'always-multiline',
        exports: 'always-multiline',
      }],
    },
  },

  {
    rules: {
      // Dynamic code evaluation is never needed here.
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      'no-script-url': 'error',
    },
  },
];


/******************************************************************************/
