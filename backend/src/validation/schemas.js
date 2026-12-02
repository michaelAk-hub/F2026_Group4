// The shape of the request bodies of the reservation and payment routes (task 7.4).
// Only the SHAPE is checked here: is it there, is it text, is it not absurdly long.
// The business rules (start in the past, 24 hours at most, Luhn check, ...) stay in the controllers
// and in paymentService, with the same messages as before.
const Joi = require('joi');

// One friendly text for every way a value can be wrong: missing, not text, empty or too long
const say = (text) => ({
  'any.required': text,
  'string.base': text,
  'string.empty': text,
  'string.max': text,
});

// POST /api/reservations
const createReservationBody = Joi.object({
  spotId: Joi.string().trim().max(50).required().messages(say('Please choose a parking spot.')),
  startTime: Joi.string().trim().max(50).required().messages(say('Please give a start and an end time.')),
  endTime: Joi.string().trim().max(50).required().messages(say('Please give a start and an end time.')),
}).messages({ 'object.base': 'The request body must be a JSON object.' });

// POST /api/payments
// The card fields are optional HERE on purpose: paymentService.validateCard() reports every card
// problem together (RQ27). They only have to be text, so a number or an object cannot get through.
const payBody = Joi.object({
  reservationId: Joi.string().trim().max(50).required().messages(say('Please choose a reservation to pay for.')),
  cardName: Joi.string().allow('').max(100).messages(say('Please enter the name on the card.')),
  cardNumber: Joi.string().allow('').max(30).messages(say('The card number is not valid.')),
  expiry: Joi.string().allow('').max(10).messages(say('Please enter the expiry date as MM/YY.')),
  cvv: Joi.string().allow('').max(10).messages(say('The CVV must be 3 or 4 digits.')),
}).messages({ 'object.base': 'The request body must be a JSON object.' });

module.exports = { createReservationBody, payBody };
