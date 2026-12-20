import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: [
      '{apps,packages}/**/src/**/*.test.ts',
      'tests/{property,differential,planning}/**/*.test.ts',
    ],
  },
})
