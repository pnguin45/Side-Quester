// Start the server: node server/index.js
import { createServer } from 'node:http';
import { createApp } from './app.js';

const app = await createApp();
const port = +process.env.PORT || 3000;
const server = createServer((req, res) => app.handle(req, res));
server.listen(port, () => console.log(`Sidequest is running at http://localhost:${port}`));

// Clear expired sessions once an hour.
setInterval(() => app.db.run('DELETE FROM sessions WHERE expires_at < ?', Date.now()), 3600e3).unref();
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => server.close(() => process.exit(0)));
