import { createApp } from './app.js';

const port = Number(process.env.PORT) || 3000;

try {
  const app = await createApp({
    timeZone: process.env.TZ_NAME || 'Asia/Kolkata',
    pmStartHour: Number(process.env.PM_START_HOUR) || 15,
  });
  // HOST=127.0.0.1 keeps the app reachable only through a web server (nginx) on the same machine.
  const host = process.env.HOST || '0.0.0.0';
  app.listen(port, host, () => console.log(`Line Check running on http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`));
} catch (err) {
  console.error(`Could not start: ${err.message}`);
  process.exit(1);
}
