const router = require("express").Router();
const c = require("../controllers/bookingController");

router.get("/seats", c.getSeats);
router.post("/hold", c.holdSeat);
router.post("/book", c.bookSeat);

module.exports = router;
