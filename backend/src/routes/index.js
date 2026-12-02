const express = require('express');
const healthRoutes = require('./health');
const authRoutes = require('./auth');

const router = express.Router();

// One log line for every request to the reservation and payment routes (Member 4, week 7)
router.use(['/reservations', '/payments'], require('../middleware/requestLogger'));

// /api/health
router.use('/health', healthRoutes);

// /api/auth (register / login)
router.use('/auth', authRoutes);

// /api/spots (Member 5, week 2)
router.use('/spots', require('./spots'));

// /api/me, /api/reservations/mine and /api/payments/mine (Member 5, week 5).
// The two history routes are added BEFORE /reservations and /payments of Members 3 and 4.
const { requireAuth, requireRole } = require('../middleware/auth');
const { myReservations, myPayments } = require('../controllers/historyController');
router.use('/me', require('./me'));
router.get('/reservations/mine', requireAuth, requireRole('driver'), myReservations);
router.get('/payments/mine', requireAuth, requireRole('driver'), myPayments);

// /api/admin/dashboard (Member 5, week 6): occupancy and revenue, administrators only
const { adminDashboard } = require('../controllers/adminDashboardController');
router.get('/admin/dashboard', requireAuth, requireRole('admin'), adminDashboard);

// /api/reports?range=daily|weekly|monthly (Member 5, week 7): usage, revenue and violations, administrators only
const { adminReports } = require('../controllers/reportsController');
router.get('/reports', requireAuth, requireRole('admin'), adminReports);

// /api/reservations (Member 3, week 4)
router.use('/reservations', require('./reservations'));

// /api/payments (Member 4, week 4)
router.use('/payments', require('./payments'));

// /api/sensors: add, update and remove sensors, only for administrators (Member 3, week 6)
router.use('/sensors', require('./sensors'));

// /api/violations: list, resolve and dismiss violations, only for administrators (Member 4, week 6)
router.use('/violations', require('./violations'));

module.exports = router;
