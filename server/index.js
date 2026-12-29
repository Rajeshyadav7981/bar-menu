import { createApp } from './app.js';

const port = Number(process.env.PORT) || 3000;

try {
  const app = await createApp({ timeZone: process.env.TZ_NAME || 'Asia/Kolkata' });
  app.listen(port, () => console.log(`Line Check running on http://localhost:${port}`));
} catch (err) {
  console.error(`Could not start: ${err.message}`);
  process.exit(1);
}
