import js from '@eslint/js'
import stylistic from '@stylistic/eslint-plugin'
import { defineConfig, globalIgnores } from 'eslint/config'
import ts from 'typescript-eslint'
import prettier from 'eslint-config-prettier/flat'
import importX from 'eslint-plugin-import-x'
import hooks from 'eslint-plugin-react-hooks'
import router from '@tanstack/eslint-plugin-router'
import globals from 'globals'

const modelSdk = {
  regex: '^(@anthropic-ai/|@openai/|openai(?:/|$))',
  message: '通过 Runtime Provider 调用模型，SDK 只在 Agent Runtime 内使用。',
}
const subprocess = {
  regex: '^(?:node:)?child_process$',
  message: '隔离子进程只能由 Agent Runtime 启动。',
}
const runtime = {
  regex: '^(?:@research/agent-runtime)(?:/|$)|(?:^|/)agent-runtime(?:/|$)',
  message: '仅服务端可接入 Agent Runtime。',
}
const database = {
  regex:
    '^(?:@research/database|better-sqlite3|drizzle-orm|node:sqlite)(?:/|$)|(?:^|/)(?:packages/)?database(?:/|$)|(?:^|/)server/|[.]server(?:[.]|$)',
  message: '数据库仅供服务端使用，页面请通过同源 API 访问。',
}
const framework = {
  regex: '^(?:react|react-dom|@tanstack/[^/]+|@research/web)(?:/|$)|(?:^|/)apps/web/',
  message: '项目领域规则应独立于 React、TanStack 和 Web 应用。',
}

// ESLint's no-restricted-imports checks static imports and re-exports only.
function boundaries(...patterns) {
  return {
    'no-restricted-imports': ['error', { patterns }],
    'no-restricted-syntax': [
      'error',
      ...patterns.map(({ regex, message }) => ({
        selector: 'ImportExpression[source.value=' + new RegExp(regex).toString() + ']',
        message,
      })),
    ],
  }
}

export default defineConfig(
  globalIgnores([
    '**/{.output,.nitro,.tanstack,dist,test-results,playwright-report}/**',
    '**/routeTree.gen.ts',
  ]),
  {
    files: ['**/*.{js,mjs,cjs,ts,tsx}'],
    extends: [js.configs.recommended],
    plugins: { 'import-x': importX, '@stylistic': stylistic },
    rules: {
      'import-x/no-duplicates': 'error',
      'import-x/no-self-import': 'error',
      'import-x/first': 'error',
      'import-x/newline-after-import': 'error',
      // Prettier keeps blank lines but never adds them; --fix inserts them around exports.
      '@stylistic/padding-line-between-statements': [
        'error',
        { blankLine: 'always', prev: 'export', next: '*' },
        { blankLine: 'always', prev: '*', next: 'export' },
      ],
    },
  },
  {
    files: ['**/*.{js,mjs,cjs}'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [ts.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      '@typescript-eslint/no-unsafe-type-assertion': 'error',
    },
  },
  {
    files: ['apps/web/src/**/*.{ts,tsx}'],
    extends: [
      hooks.configs.flat.recommended,
      router.configs['flat/react-recommended-type-checked'],
    ],
  },
  {
    files: ['apps/*/src/**/*', 'packages/*/src/**/*'],
    ignores: ['packages/agent-runtime/**'],
    rules: boundaries(modelSdk, subprocess),
  },
  {
    files: ['apps/web/src/**/*'],
    ignores: ['apps/web/src/server/**', 'apps/web/src/routes/api/**', 'apps/web/src/server.ts'],
    rules: boundaries(modelSdk, subprocess, database, runtime),
  },
  {
    files: ['packages/{projects,planning}/src/**/*'],
    rules: boundaries(modelSdk, subprocess, database, framework, runtime),
  },
  {
    files: ['packages/agent-runtime/src/**/*'],
    rules: boundaries(database, framework),
  },
  {
    files: ['packages/database/src/**/*'],
    rules: boundaries(modelSdk, subprocess, runtime),
  },
  {
    files: ['packages/agent-runtime/src/mock.ts'],
    rules: boundaries(database, framework, modelSdk, subprocess, {
      regex: '^(?:node:|[.])',
      message: '模拟通道只依赖规划契约。',
    }),
  },
  prettier,
)
