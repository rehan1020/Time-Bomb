import express from 'express';
import type { PaymentMeta } from './types';
import { processPayment, processCriticalPayment } from '@services/index';

const app = express();

app.post('/pay', (req, res) => {
  const meta: PaymentMeta = { id: req.body?.id ?? '1' };
  const result = processPayment(100);
  res.json({ id: meta.id, result });
});

app.post('/pay-critical', (_req, res) => {
  res.json({ result: processCriticalPayment(200) });
});

export async function loadPlugin(pluginName: string) {
  return import(pluginName);
}

export default app;
