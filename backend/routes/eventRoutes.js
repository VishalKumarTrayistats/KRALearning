const express = require('express');
const eventController = require('../controllers/eventController');

const router = express.Router();

router.get('/health', eventController.health);
router.post('/hit', eventController.recordHit);
router.get('/stats', eventController.getStats);
router.delete('/reset', eventController.resetAll);

module.exports = router;
