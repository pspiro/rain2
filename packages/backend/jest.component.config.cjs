/** @type {import('jest').Config} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  rootDir: '.',
  roots: ['<rootDir>/test/component'],
  testMatch: ['**/*.spec.ts'],
  transform: {
    '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.json' }],
  },
  globalSetup: '<rootDir>/test/component/global-setup.ts',
  globalTeardown: '<rootDir>/test/component/global-teardown.ts',
  setupFiles: ['<rootDir>/test/component/setup-env.ts'],
  testTimeout: 180000,
};
