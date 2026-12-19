// Generates the web app of every catalog portal: portals/<id>/web/ (package.json, index.html, favicon, Vite and
// TypeScript config, src/main.tsx). Every file here is generated, so re-running overwrites them; change this script
// (or @dashapp/platform-ui) instead of the generated files.
// A portal with its own pages keeps them in portals/<id>/web/src/custom.tsx (exporting `custom`, never generated)
// and lists the packages they need in portals/<id>/web.json: { "dependencies": {...}, "devDependencies": {...} }.
// "ownMain": true in web.json keeps a hand-written src/main.tsx (a portal with public pages outside the sign-in).
// "ownTests": true keeps a hand-written vitest.config.ts that measures the coverage itself (one scripts/coverage.mjs skips).
// Such a portal also gets vitest: `npm test` runs its src/**/*.test.tsx with @dashapp/platform-ui/testing.
//   node scripts/gen-web.mjs
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const catalog = JSON.parse(readFileSync(join(root, 'catalog/apps.json'), 'utf8'));
const ui = JSON.parse(readFileSync(join(root, 'ui/package.json'), 'utf8'));
const favicon = join(root, '../dashapp/website/public/favicon.svg');

const versions = { ...ui.dependencies, ...ui.devDependencies, '@vitejs/plugin-react': '6.3.1' };
const pin = (name) => {
  if (!versions[name]) throw new Error(`ui/package.json has no version for ${name}`);
  return versions[name];
};

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
const escapeHtml = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// What a portal with its own pages needs to test them (versions from ui/package.json).
const testing = ['vitest', 'jsdom', '@testing-library/dom', '@testing-library/jest-dom', '@testing-library/react', '@testing-library/user-event'];

function files(app) {
  const dir = join(root, 'portals', app.id);
  const extra = existsSync(join(dir, 'web.json')) ? JSON.parse(readFileSync(join(dir, 'web.json'), 'utf8')) : {};
  const custom = existsSync(join(dir, 'web/src/custom.tsx'));
  // Pages of its own are tested like ui/: vitest, jsdom and the helpers of @dashapp/platform-ui/testing.
  const tests = custom && !extra.ownTests
    ? {
        'vitest.config.ts': `import { defineConfig } from 'vitest/config';

// Tests of the ${app.name} portal's own pages (src/**/*.test.tsx), with the shared setup of @dashapp/platform-ui.
export default defineConfig({
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['@dashapp/platform-ui/test/setup'],
    css: false,
  },
});
`,
      }
    : {};
  return {
    ...tests,
    'package.json': json({
      name: `@dashapp/web-${app.id}`,
      private: true,
      type: 'module',
      scripts: {
        dev: 'vite',
        build: 'vite build',
        preview: 'vite preview',
        typecheck: 'tsc --noEmit',
        ...(custom ? { test: extra.ownTests ? 'vitest run --coverage' : 'vitest run --passWithNoTests' } : {}),
      },
      dependencies: { '@dashapp/platform-ui': '*', react: pin('react'), 'react-dom': pin('react-dom'), ...extra.dependencies },
      devDependencies: {
        '@types/react': pin('@types/react'),
        '@types/react-dom': pin('@types/react-dom'),
        '@vitejs/plugin-react': pin('@vitejs/plugin-react'),
        typescript: pin('typescript'),
        vite: pin('vite'),
        ...(custom ? Object.fromEntries(testing.map((name) => [name, pin(name)])) : {}),
        ...extra.devDependencies,
      },
    }),
    'index.html': `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="description" content="${escapeHtml(app.summary)}" />
    <meta name="color-scheme" content="light dark" />
    <meta name="theme-color" content="#f6f5f8" media="(prefers-color-scheme: light)" />
    <meta name="theme-color" content="#0d0c10" media="(prefers-color-scheme: dark)" />
    <meta name="theme-color" content="#f6f5f8" />
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <title>${escapeHtml(app.name)} · DashApp</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`,
    'vite.config.ts': `import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// ${app.name} portal. In development, the API runs with \`cargo run -p portal-${app.id}\` on port ${app.port}.
const api = 'http://localhost:${app.port}';

export default defineConfig({
  plugins: [react()],
  server: { port: ${app.port + 1000}, proxy: { '/api': api, '/health': api } },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // Libraries change less often than the app: separate chunks stay cached across releases.
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\\\/]/ },
            { name: 'mui', test: /node_modules[\\\\/](@mui|@emotion|@babel|stylis|@popperjs|react-transition-group)[\\\\/]/ },
            { name: 'charts', test: /node_modules[\\\\/](chart\\.js|react-chartjs-2|@kurkle)[\\\\/]/ },
          ],
        },
      },
    },
  },
});
`,
    'tsconfig.json': json({
      compilerOptions: {
        target: 'ES2023',
        lib: ['ES2023', 'DOM', 'DOM.Iterable'],
        module: 'ESNext',
        moduleResolution: 'bundler',
        jsx: 'react-jsx',
        strict: true,
        allowImportingTsExtensions: true,
        verbatimModuleSyntax: true,
        resolveJsonModule: true,
        noEmit: true,
        skipLibCheck: true,
        types: custom ? ['vite/client', 'vitest/globals', '@testing-library/jest-dom/vitest'] : ['vite/client'],
      },
      include: custom ? ['src', 'vite.config.ts', 'vitest.config.ts'] : ['src', 'vite.config.ts'],
    }),
    ...(extra.ownMain ? {} : { 'src/main.tsx': `import { PortalApp, type PortalDefinition } from '@dashapp/platform-ui';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import portal from '../../portal.json';
${custom ? "import { custom } from './custom.tsx';\n" : ''}
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PortalApp definition={portal as PortalDefinition}${custom ? ' custom={custom}' : ''} />
  </StrictMode>,
);
` }),
  };
}

for (const app of catalog.apps) {
  const web = join(root, 'portals', app.id, 'web');
  for (const [name, content] of Object.entries(files(app))) {
    const file = join(web, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  mkdirSync(join(web, 'public'), { recursive: true });
  copyFileSync(favicon, join(web, 'public/favicon.svg'));
}
console.log(`Generated ${catalog.apps.length} web apps in portals/<id>/web.`);
