import js from '@eslint/js';
import stylistic from '@stylistic/eslint-plugin';
import svelte from 'eslint-plugin-svelte';
import globals from 'globals';


/******************************************************************************/


/* A simple set of linter rules boosted from the root and with some svelte
 * tacked in.
 *
 * This is the same basic set as the other, but with broken Svelte constructs
 * added in to save me from myself. */
export default [
  js.configs.recommended,
  ...svelte.configs.recommended,

  {
    files: ['src/**/*.{js,svelte}'],
    languageOptions: {
      globals: { ...globals.browser },
    },
  },

  {
    files: ['test/**/*.js', 'tools/**/*.js', 'rollup.config.js', 'eslint.config.js'],
    languageOptions: {
      globals: { ...globals.node },
    },
  },

  {
    files: ['src/lib/version.js'],
    languageOptions: {
      globals: { __AGORDISTO_VERSION__: 'readonly' },
    },
  },

  {
    plugins: { '@stylistic': stylistic },
    rules: {
      // Semicolons are required, because I am a dick.
      '@stylistic/semi': ['error', 'always'],

      // A trailing comma belongs on the last item only when the closing
      // bracket is on its own line; single-line lists stay compact.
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

  {
    files: ['src/lib/engine.js'],
    rules: {
      // The schema editor and console evaluate user-entered code on purpose.
      'no-new-func': 'off',
    },
  },

  {
    rules: {
      // These client maps are plain lookup tables, not reactive state. .
      'svelte/prefer-svelte-reactivity': 'off',
    },
  },
];


/******************************************************************************/
