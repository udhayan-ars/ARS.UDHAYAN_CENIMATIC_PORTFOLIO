const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(
  helmet({
    contentSecurityPolicy: false,
    hsts: false,
    crossOriginEmbedderPolicy: false,
  })
);

app.use(cors());
app.use(express.json({ limit: '25kb' }));
app.use(express.urlencoded({ extended: false, limit: '25kb' }));

// Rate Limiters
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests, please try again later.' },
});

const actionLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 150,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Rate limit exceeded. Please wait before submitting again.' },
});

app.use('/api/', apiLimiter);

// -------------------------------------------------------------
// API Routes (Mounted directly from api/ handlers for single source of truth)
// -------------------------------------------------------------
app.get('/api/stats', require('./api/stats.js'));
app.post('/api/register-visitor', actionLimiter, require('./api/register-visitor.js'));
app.post('/api/contact', actionLimiter, require('./api/contact.js'));

// Serve Static Frontend
app.use(express.static(path.join(__dirname)));

// Fallback all other routes to index.html
app.use((req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// Start Server
app.listen(PORT, () => {
  console.log(`[Cyber Command Center] Server running on port ${PORT}`);
});
