// @ts-check
import node from '@astrojs/node';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'astro/config';
import { visitorDataPaths } from './shared/paths.mjs';

const adapter = node({ mode: 'standalone' });
const configureAdapter = adapter.hooks['astro:config:done'];
adapter.hooks['astro:config:done'] = (context) => configureAdapter?.({
  ...context,
  setAdapter: (configured) => context.setAdapter({
    ...configured,
    serverEntrypoint: new URL('./server/visitor-entry.mjs', import.meta.url),
  }),
});

// https://astro.build/config
export default defineConfig({
  site: 'https://www.xinshenghuozhinan.com',
  trailingSlash: 'always',
  output: 'static',
  adapter,
  integrations: [{
    name: 'nlg-external-data',
    hooks: {
      'astro:config:setup': ({ command }) => {
        if (command === 'dev') visitorDataPaths();
        if (command === 'preview') visitorDataPaths({ strict: true });
      },
      'astro:build:start': () => { visitorDataPaths({ strict: true }); },
    },
  }],
  vite: {
    plugins: [tailwindcss()],
  },
});
