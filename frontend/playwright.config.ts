import { defineConfig } from '@playwright/test'
import { resolve } from 'node:path'

const port = Number(process.env.KEI_HUB_E2E_PORT ?? 18187)
const baseURL = `http://127.0.0.1:${port}`
const python = resolve('../backend/.venv/Scripts/python.exe')
export default defineConfig({
  testDir: '.',
  testMatch: ['**/tests/browser/*.spec.ts', '**/e2e/*.spec.ts'],
  workers: 1,
  retries: 0,
  reporter: 'list',
  outputDir: '../.tmp/browser-results',
  use: {
    baseURL,
    channel: 'msedge',
    locale: 'zh-CN',
    viewport: { width: 1440, height: 900 },
    screenshot: 'only-on-failure',
    video: 'off',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `"${python}" -m uvicorn kei_hub.api.app:app --host 127.0.0.1 --port ${port}`,
    url: baseURL + '/api/v1/health',
    reuseExistingServer: false,
    env: { KEI_HUB_WEB_DIR: resolve('dist'), PYTHONDONTWRITEBYTECODE: '1' },
  },
})
