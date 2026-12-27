const express = require('express');
const { register, login } = require('../controllers/authController');
const createRateLimiter = require('../middleware/rateLimitMiddleware');

const router = express.Router();

const loginRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: 'Too many login attempts. Please wait a few minutes and try again.',
});

router.post('/register', register);
router.post('/login', loginRateLimiter, login);

module.exports = router;
