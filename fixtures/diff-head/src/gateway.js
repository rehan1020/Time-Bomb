const routes = require('./routes');
const express = require('express');
const app = express();

app.get('/health', (req, res) => {
  res.send('ok');
});

module.exports = app;
