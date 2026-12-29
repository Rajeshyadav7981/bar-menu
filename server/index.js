import { createApp } from './app.js';

const port = Number(process.env.PORT) || 3000;

try {
  const app = await createApp({
    timeZone: process.env.TZ_NAME || 'Asia/Kolkata',
    pmStartHour: Number(process.env.PM_START_HOUR) || 15,
  });
  app.listen(port, () => console.log(`Line Check running on http://localhost:${port}`));
} catch (err) {
  console.error(`Could not start: ${err.message}`);
  process.exit(1);
}
