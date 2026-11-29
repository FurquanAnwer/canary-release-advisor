import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ command, mode }) => {
  // Fail the build rather than publish a blank page.
  if (command === 'build' && !loadEnv(mode, process.cwd()).VITE_FLAGSMITH_ENVIRONMENT_ID) {
    throw new Error('Set VITE_FLAGSMITH_ENVIRONMENT_ID before building.');
  }
  return {
    server: { proxy: { '/api/live': 'http://127.0.0.1:8787' } },
  };
});
