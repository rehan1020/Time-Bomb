const express = require('express');
const app = express();

app.get('/health', (_req, res) => {
  res.json({ ok: true });
});

export default app;
