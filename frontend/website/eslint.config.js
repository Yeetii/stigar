import tsParser from '@typescript-eslint/parser';
import tsPlugin from '@typescript-eslint/eslint-plugin';
import svelte from 'eslint-plugin-svelte';
import eslintConfigPrettier from 'eslint-config-prettier';

export default [
    {
        ignores: [
            '.DS_Store',
            'node_modules/**',
            'build/**',
            '.svelte-kit/**',
            'package/**',
            '.env',
            '.env.*',
            'pnpm-lock.yaml',
            'package-lock.json',
            'yarn.lock',
        ],
    },
    ...tsPlugin.configs['flat/recommended'],
    ...svelte.configs['flat/recommended'],
    {
        files: ['**/*.{ts,tsx}'],
        languageOptions: {
            parser: tsParser,
            parserOptions: {
                sourceType: 'module',
                ecmaVersion: 2020,
            },
        },
    },
    {
        files: ['**/*.svelte'],
        languageOptions: {
            parserOptions: {
                parser: tsParser,
            },
        },
    },
    {
        files: ['**/*.{js,mjs,cjs,ts,tsx,svelte}'],
        rules: {
            'no-var': 'off',
            'no-undef': 'off',
            '@typescript-eslint/no-unused-expressions': 'off',
            'prefer-const': 'off',
            '@typescript-eslint/no-explicit-any': 'off',
            '@typescript-eslint/no-unsafe-function-type': 'off',
            '@typescript-eslint/ban-ts-comment': 'off',
            '@typescript-eslint/no-unused-vars': [
                'warn',
                {
                    argsIgnorePattern: '^_',
                    varsIgnorePattern: '^_',
                    caughtErrorsIgnorePattern: '^_',
                },
            ],
            'svelte/no-at-html-tags': 'off',
            'svelte/no-unused-svelte-ignore': 'off',
            'svelte/no-useless-mustaches': 'off',
            'svelte/require-each-key': 'off',
            'svelte/no-navigation-without-resolve': 'off',
            'svelte/prefer-svelte-reactivity': 'off',
        },
    },
    eslintConfigPrettier,
];
