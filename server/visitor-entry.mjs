import { visitorDataPaths } from '../shared/paths.mjs';

// The standalone adapter starts listening at import time. Validate before importing it.
visitorDataPaths({ strict: true });
const { handler, options, startServer } = await import('@astrojs/node/server.js');
export { handler, options, startServer };
