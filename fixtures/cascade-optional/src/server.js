const express = require('express');
const app = express();

try {
  app.get('/api/v1/users', (req, res) => {
    res.json({ users: [] });
  });
} catch (err) {
  console.error('Failed to register route', err);
}

app.listen(8080);
