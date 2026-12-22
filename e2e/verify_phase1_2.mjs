import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '../frontend/node_modules/playwright/index.mjs';

const ARTIFACT_DIR = process.argv[2];
const BASE_URL = process.argv[3] || 'http://127.0.0.1:4173';

if (!ARTIFACT_DIR) {
  throw new Error('Artifact output directory argument is required');
}

fs.mkdirSync(ARTIFACT_DIR, { recursive: true });

function findBrowserExecutable() {
  const chrome = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  if (fs.existsSync(chrome)) return chrome;
  const localAppData = process.env.LOCALAPPDATA || '';
  const pwRoot = path.join(localAppData, 'ms-playwright');
  if (fs.existsSync(pwRoot)) {
    const dirs = fs.readdirSync(pwRoot).filter((d) => d.startsWith('chromium-'));
    for (const dir of dirs) {
      const exe = path.join(pwRoot, dir, 'chrome-win64', 'chrome.exe');
      if (fs.existsSync(exe)) return exe;
      const exeAlt = path.join(pwRoot, dir, 'chrome-win', 'chrome.exe');
      if (fs.existsSync(exeAlt)) return exeAlt;
    }
  }
  return undefined;
}

async function assertNoHorizontalOverflow(page, label) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  if (metrics.scrollWidth > metrics.clientWidth) {
    throw new Error(
      `Horizontal overflow detected (${label}): scrollWidth=${metrics.scrollWidth} > clientWidth=${metrics.clientWidth}`,
    );
  }
}

async function main() {
  const executablePath = findBrowserExecutable();
  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
  });

  const consoleErrors = [];
  const pageErrors = [];

  try {
    // 1. Desktop Welcome Screen (DIA Dark)
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page.getByRole('heading', { name: 'What can I help you build today?' }).waitFor();
    await assertNoHorizontalOverflow(page, 'desktop-welcome');
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, 'phase2_desktop_welcome_dark.png'),
    });

    // 2. Submit message with markdown + table + code + math + chart & open Workspace
    const textarea = page.getByLabel('Message bhaiAI');
    await textarea.fill(
      [
        'Analyze architecture progress:',
        '',
        '```ts',
        'const app = "bhaiAI v0.1.0";',
        '```',
        '',
        '$$E = mc^2$$',
        '',
        '```chart',
        '{"type":"bar","title":"Phase Readiness","unit":"%","data":[{"label":"P1","value":100},{"label":"P2","value":100},{"label":"P3","value":0}]}',
        '```',
      ].join('\n'),
    );
    await page.getByRole('button', { name: 'Send message' }).click();
    await page
      .getByText('Phase 02 UI Active — AI Provider Runtime Connects in Phase 03')
      .waitFor();

    // Open collapsible Developer Workspace on demand
    await page.getByRole('button', { name: /Developer Workspace/i }).click();
    await page.getByRole('complementary', { name: 'Developer Workspace' }).waitFor();
    await assertNoHorizontalOverflow(page, 'desktop-chat-workspace');
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, 'phase2_desktop_chat_workspace.png'),
    });

    // Close Workspace and open Settings -> Appearance -> Light + Celestial
    await page.getByRole('button', { name: 'Close Developer Workspace' }).click();
    await page.getByRole('button', { name: /^Settings$/i }).click();
    await page.getByRole('dialog', { name: 'Settings' }).waitFor();
    await page.getByRole('button', { name: 'Appearance' }).click();
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, 'phase2_settings_modal.png'),
    });

    await page.getByRole('button', { name: 'light' }).click();
    await page.getByRole('button', { name: 'Celestial' }).click();
    await page.getByRole('button', { name: 'Close settings' }).click();

    // Verify persistence across reload via backend SQLite
    await page.reload({ waitUntil: 'networkidle' });
    const themeAfterReload = await page.evaluate(() => ({
      theme: document.documentElement.getAttribute('data-theme'),
      atmosphere: document.documentElement.getAttribute('data-atmosphere'),
    }));
    if (themeAfterReload.theme !== 'light' || themeAfterReload.atmosphere !== 'celestial') {
      throw new Error(`Settings persistence mismatch: ${JSON.stringify(themeAfterReload)}`);
    }
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, 'phase2_desktop_light_celestial.png'),
    });

    // Reset back to dark/charcoal so default stays clean
    await page.getByRole('button', { name: /^Settings$/i }).click();
    await page.getByRole('button', { name: 'Data Management' }).click();
    await page.getByRole('button', { name: 'Reset' }).click();
    await page.getByRole('button', { name: 'Close settings' }).click();

    // 3. Mobile Responsive Viewport (390x844)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(450);
    await assertNoHorizontalOverflow(page, 'mobile-welcome');
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, 'phase2_mobile_welcome.png'),
    });

    // Open mobile navigation drawer
    await page.getByRole('button', { name: 'Open navigation menu' }).click();
    await page.getByRole('dialog', { name: 'Navigation menu' }).waitFor();
    await assertNoHorizontalOverflow(page, 'mobile-drawer');
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, 'phase2_mobile_sidebar.png'),
    });

    if (consoleErrors.length > 0 || pageErrors.length > 0) {
      throw new Error(
        `Runtime errors found: console=${JSON.stringify(consoleErrors)} page=${JSON.stringify(pageErrors)}`,
      );
    }

    console.log(
      JSON.stringify({
        ok: true,
        screenshots: [
          'phase2_desktop_welcome_dark.png',
          'phase2_desktop_chat_workspace.png',
          'phase2_settings_modal.png',
          'phase2_desktop_light_celestial.png',
          'phase2_mobile_welcome.png',
          'phase2_mobile_sidebar.png',
        ],
        themeAfterReload,
      }),
    );
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
