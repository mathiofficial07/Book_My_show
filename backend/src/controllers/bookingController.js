const redis = require("../config/redis");
const db = require("../config/mysql");
const { v4: uuid } = require("uuid");
const socket = require("../socket");

exports.getSeats = (req, res) => {
  db.query("SELECT seat_id,status FROM seats", (err, rows) => {
    res.json(rows);
  });
};

exports.holdSeat = async (req, res) => {
  const { seatId, user } = req.body;
  const key = `seat:${seatId}`;

  if (await redis.get(key))
    return res.status(409).json({ msg: "Seat locked" });

  await redis.set(key, user, { EX: 60 });

  socket.getIO().emit("seatUpdate", { seatId, status: "HELD" });

  res.json({ msg: "Seat held" });
};

exports.bookSeat = async (req, res) => {
  const { seatId, user } = req.body;
  const key = `seat:${seatId}`;

  if (!(await redis.get(key)))
    return res.status(400).json({ msg: "Hold expired" });

  await redis.del(key);

  db.query(
    "UPDATE seats SET status='BOOKED', booked_by=? WHERE seat_id=?",
    [user, seatId]
  );

  socket.getIO().emit("seatUpdate", { seatId, status: "BOOKED" });

  res.json({ msg: "Seat booked" });
};
