// Checks the body of a request against a Joi schema BEFORE the controller runs (task 7.4).
//   router.post('/', validate(createReservationBody), createReservation);
// A wrong or missing body gives 400 with a friendly message, never a 500.
// Fields that are not in the schema are removed, so a controller only sees what it expects.
function validate(schema) {
  return (req, res, next) => {
    const { error, value } = schema.validate(req.body || {}, { abortEarly: false, stripUnknown: true });

    if (error) {
      const details = error.details.map((detail) => detail.message);
      return res.status(400).json({ message: details[0], details });
    }

    req.body = value;
    next();
  };
}

module.exports = validate;
