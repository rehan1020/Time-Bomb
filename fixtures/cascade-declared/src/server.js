const express = require('express');
const app = express();

app.get('/api/v1/users', (req, res) => {
  res.json({ users: [] });
});

app.listen(8080);
