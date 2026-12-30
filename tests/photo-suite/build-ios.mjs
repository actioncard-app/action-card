// Build a simulator-only entry point. The normal index and release bundle have no fixture hooks.
import { build } from 'vite';

await build({
  configLoader: 'runner',
  plugins: [{
    name: 'photo-suite-ios',
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        const main = '<script type="module" src="/src/main.tsx">';
        if (!html.includes(main)) throw Error('Cannot locate the app entry point');
        return html.replace(main, '<script type="module" src="/tests/photo-suite/ios.mjs"></script>\n    ' + main);
      },
    },
  }],
});
