// `wrangler dev` wants its assets directory to exist. In development Vite
// serves the frontend, so dist/ may be empty on a fresh clone — create a
// placeholder so the API worker boots without a confusing error.
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';

if (!existsSync('dist/index.html')) {
  mkdirSync('dist', { recursive: true });
  writeFileSync(
    'dist/index.html',
    '<!doctype html><meta charset="utf-8"><title>dev</title>' +
      '<p>Dev placeholder. The app is served by Vite on port 5173. ' +
      'Run <code>npm run build</code> to generate the real bundle.</p>\n',
  );
}
