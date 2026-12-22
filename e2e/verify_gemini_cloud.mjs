import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium } from '../frontend/node_modules/playwright/index.mjs';

const ARTIFACT_DIR = process.argv[2];
const BASE_URL = process.argv[3] || 'http://127.0.0.1:4173';
const GEMINI_PORT = Number(process.argv[4] || 18443);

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
    }
  }
  return undefined;
}

export function startLocalGeminiSim(port) {
  let turnCount = 0;
  const VALID_KEY = 'AIzaVerifyPlaywrightTest999';

  const server = http.createServer((req, res) => {
    if (req.method === 'GET' && req.url?.startsWith('/models')) {
      const key = req.headers['x-goog-api-key'];
      if (key !== VALID_KEY) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'API key not valid.' } }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          models: [
            {
              name: 'models/gemini-2.5-flash',
              displayName: 'Gemini 2.5 Flash',
              supportedGenerationMethods: ['generateContent'],
              inputTokenLimit: 1048576,
            },
            {
              name: 'models/gemini-2.5-pro',
              displayName: 'Gemini 2.5 Pro',
              supportedGenerationMethods: ['generateContent'],
              inputTokenLimit: 1048576,
            },
          ],
        }),
      );
      return;
    }

    if (req.method === 'POST' && req.url?.includes(':streamGenerateContent')) {
      let raw = '';
      req.on('data', (chunk) => {
        raw += chunk;
      });
      req.on('end', () => {
        turnCount += 1;
        const parsed = JSON.parse(raw || '{}');
        const contents = parsed.contents || [];
        const lastPrompt = contents[contents.length - 1]?.parts?.[0]?.text || '';

        res.writeHead(200, { 'Content-Type': 'text/event-stream' });

        if (lastPrompt.includes('STOP_TEST')) {
          let step = 0;
          const timer = setInterval(() => {
            step += 1;
            if (res.writableEnded) {
              clearInterval(timer);
              return;
            }
            const ev = { candidates: [{ content: { parts: [{ text: `part-${step} ` }] } }] };
            res.write(`data: ${JSON.stringify(ev)}\n\n`);
            if (step >= 20) {
              clearInterval(timer);
              res.end();
            }
          }, 150);
          req.on('close', () => clearInterval(timer));
          return;
        }

        const reply = [
          `Cloud Gemini response (turn ${turnCount}, history turns: ${contents.length}):`,
          '',
          '```python',
          'def greet(name: str) -> str:',
          '    return f"Hello from Gemini, {name}!"',
          '```',
        ].join('\n');

        res.write(
          `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: reply }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 15, candidatesTokenCount: 21, totalTokenCount: 36 } })}\n\n`,
        );
        res.end();
      });
      return;
    }

    res.writeHead(404);
    res.end();
  });

  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => resolve({ server, VALID_KEY }));
  });
}

async function assertNoHorizontalOverflow(page, label) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  if (metrics.scrollWidth > metrics.clientWidth) {
    throw new Error(`Horizontal overflow (${label}): ${metrics.scrollWidth} > ${metrics.clientWidth}`);
  }
}

async function main() {
  const { server: mockGemini, VALID_KEY } = await startLocalGeminiSim(GEMINI_PORT);
  const executablePath = findBrowserExecutable();
  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
  });

  const consoleErrors = [];
  const pageErrors = [];
  const httpErrors = [];

  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      if (res.status() >= 400) {
        httpErrors.push(`${res.status()} ${res.url()}`);
      }
    });

    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page.getByRole('heading', { name: 'What can I help you build today?' }).waitFor();
    await page.getByText(/Google Gemini API key required/i).waitFor();
    await assertNoHorizontalOverflow(page, 'desktop-unconfigured');
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, 'gemini_unconfigured_welcome.png'),
    });

    await page.getByRole('button', { name: /Configure Gemini Key/i }).click();
    await page.getByRole('dialog', { name: 'Settings' }).waitFor();
    await page.getByLabel('Gemini API key').fill(VALID_KEY);
    await page.getByRole('button', { name: 'Verify & Save' }).click();
    await page.getByText(/Connected to Google Gemini/i).first().waitFor();
    await page.getByRole('button', { name: 'Test Connection' }).click();
    await page.getByText(/Ready \(1\)/i).waitFor();
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, 'gemini_settings_verified.png'),
    });
    await page.getByRole('button', { name: 'Close settings' }).click();

    await page.getByLabel('Message bhaiAI').fill('Write a Python greeting');
    await page.getByRole('button', { name: 'Send message' }).click();
    await page.getByText(/Cloud Gemini response/i).waitFor();
    await page.getByText('36 tok').waitFor();
    await assertNoHorizontalOverflow(page, 'desktop-chat');
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, 'gemini_streaming_chat.png'),
    });

    await page.getByRole('button', { name: 'Regenerate response' }).click();
    await page.getByText('2/2').waitFor();

    await page.getByLabel('Message bhaiAI').fill('STOP_TEST');
    await page.getByRole('button', { name: 'Send message' }).click();
    await page.getByRole('button', { name: 'Stop generation' }).waitFor();
    await page.waitForTimeout(350);
    await page.getByRole('button', { name: 'Stop generation' }).click();
    await page.getByText('Stopped').waitFor();

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(250);
    await assertNoHorizontalOverflow(page, 'mobile-chat');
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, 'gemini_mobile_chat.png'),
    });

    if (consoleErrors.length > 0 || pageErrors.length > 0 || httpErrors.length > 0) {
      throw new Error(`Errors detected: ${JSON.stringify({ consoleErrors, pageErrors, httpErrors })}`);
    }

    console.log(JSON.stringify({ ok: true }));
  } finally {
    await browser.close();
    mockGemini.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
