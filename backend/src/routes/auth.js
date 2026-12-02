const express = require('express');
const { register, login } = require('../controllers/authController');
const { loginLimiter } = require('../middleware/security');

const router = express.Router();

// /api/auth/register and /api/auth/login
router.post('/register', register);
router.post('/login', loginLimiter, login); // max 10 wrong logins in 15 minutes (week 7)

module.exports = router;
