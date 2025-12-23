const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const Redis = require("ioredis");
const { v4: uuidv4 } = require("uuid");

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*" }
});

const redis = new Redis(); // localhost:6379

// 🔹 Send seat state to all clients
async function emitSeatState() {
  const keys = await redis.keys("seat:*");
  const seats = {};

  for (let key of keys) {
    const seatId = key.split(":")[1];
    seats[seatId] = await redis.get(key);
  }

  io.emit("seat_state", seats);
}

// 🔹 Get detailed seat information
async function getSeatSnapshot(seatId) {
  const status = await redis.get(`seat:${seatId}`);
  const holdId = await redis.get(`hold:${seatId}`);
  const userName = await redis.get(`user:${seatId}`);
  const bookedAt = await redis.get(`booked:${seatId}`);
  const holdExpiresAt = await redis.get(`expires:${seatId}`);

  return {
    seatId,
    status: status || "AVAILABLE",
    holdExpiresAt: holdExpiresAt || null,
    bookedBy: userName || null,
    bookedAt: bookedAt || null,
    holdId: holdId || null
  };
}

io.on("connection", (socket) => {
  console.log("User connected:", socket.id);

  // Client asks for seats
  socket.on("get_seats", async () => {
    await emitSeatState();
  });

  // Seed show with seats
  socket.on("seed_show", async (data) => {
    const { showId, seats } = data;
    
    // Clear existing seats
    const existingKeys = await redis.keys("seat:*");
    if (existingKeys.length > 0) {
      await redis.del(...existingKeys);
    }

    // Clear related data
    const relatedKeys = await redis.keys("*:*");
    const keysToDelete = relatedKeys.filter(key => 
      key.startsWith("hold:") || 
      key.startsWith("user:") || 
      key.startsWith("booked:") || 
      key.startsWith("expires:")
    );
    if (keysToDelete.length > 0) {
      await redis.del(...keysToDelete);
    }

    // Initialize new seats
    for (let i = 1; i <= seats; i++) {
      const seatId = `A${i}`;
      await redis.set(`seat:${seatId}`, "AVAILABLE");
    }

    await emitSeatState();
  });

  // Hold seat
  socket.on("hold_seat", async (data) => {
    const { seatId, userName, bookingId } = data;
    
    // Check if seat is available
    const currentStatus = await redis.get(`seat:${seatId}`);
    if (currentStatus !== "AVAILABLE") {
      return;
    }

    // Set seat as held
    await redis.set(`seat:${seatId}`, "HELD", "EX", 60); // 1 min hold
    await redis.set(`hold:${seatId}`, bookingId);
    await redis.set(`user:${seatId}`, userName);
    
    // Set expiration time
    const expiresAt = new Date(Date.now() + 60 * 1000).toISOString();
    await redis.set(`expires:${seatId}`, expiresAt, "EX", 60);

    // Get seat snapshot
    const seatSnapshot = await getSeatSnapshot(seatId);

    // Emit to all clients
    await emitSeatState();
    
    // Emit specific hold event
    io.emit("seat_held", {
      seatId,
      userName,
      bookingId,
      seat: seatSnapshot
    });
  });

  // Book seat
  socket.on("book_seat", async (data) => {
    const { bookingId } = data;
    
    // Find seat by booking ID
    const holdKeys = await redis.keys("hold:*");
    let seatId = null;
    
    for (const key of holdKeys) {
      const hold = await redis.get(key);
      if (hold === bookingId) {
        seatId = key.split(":")[1];
        break;
      }
    }

    if (!seatId) {
      return;
    }

    // Check current status
    const currentStatus = await redis.get(`seat:${seatId}`);
    if (currentStatus !== "HELD") {
      return;
    }

    // Get user name
    const userName = await redis.get(`user:${seatId}`);

    // Book the seat
    await redis.set(`seat:${seatId}`, "BOOKED");
    const bookedAt = new Date().toISOString();
    await redis.set(`booked:${seatId}`, bookedAt);

    // Clear hold data
    await redis.del(`hold:${seatId}`);
    await redis.del(`expires:${seatId}`);

    // Get seat snapshot
    const seatSnapshot = await getSeatSnapshot(seatId);

    // Emit to all clients
    await emitSeatState();
    
    // Emit specific booking event
    io.emit("seat_booked", {
      seatId,
      userName,
      bookingId,
      seat: seatSnapshot
    });
  });

  // Cancel hold
  socket.on("cancel_hold", async (data) => {
    const { bookingId } = data;
    
    // Find seat by booking ID
    const holdKeys = await redis.keys("hold:*");
    let seatId = null;
    
    for (const key of holdKeys) {
      const hold = await redis.get(key);
      if (hold === bookingId) {
        seatId = key.split(":")[1];
        break;
      }
    }

    if (!seatId) {
      return;
    }

    // Reset seat to available
    await redis.set(`seat:${seatId}`, "AVAILABLE");

    // Clear related data
    await redis.del(`hold:${seatId}`);
    await redis.del(`user:${seatId}`);
    await redis.del(`expires:${seatId}`);

    // Emit to all clients
    await emitSeatState();
    
    // Emit cancel event
    io.emit("hold_cancelled", {
      seatId,
      bookingId
    });
  });

  socket.on("disconnect", () => {
    console.log("User disconnected");
  });
});

server.listen(3000, () => {
  console.log("Backend running on port 3000");
});
