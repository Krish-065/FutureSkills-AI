const express = require("express");
const cors = require("cors");
const axios = require("axios");
const mongoose = require("mongoose");
const morgan = require("morgan");
require("dotenv").config();
const rateLimit = require("express-rate-limit");
const authRoutes = require("./routes/auth");
const statsRoutes = require("./routes/stats");
const { seedDefaultAdmin } = require("./config/defaultAdmin");
const app = express();

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  message: "Too many requests. Try again later."
});

app.use(cors());

app.use(express.json());
app.use(limiter);

app.use(morgan("dev"));
app.use("/api/stats", statsRoutes);

mongoose.connect(process.env.MONGO_URI, {
  dbName: "futureskills_ai",
  serverSelectionTimeoutMS: 4000
})
  .then(async () => {
    console.log("✅ MongoDB Connected");
    await seedDefaultAdmin();
  })
  .catch((err) => {
    console.log("❌ MongoDB Connection Error");
    console.log(err.message);
  });

app.use("/api/auth", authRoutes);

const PYTHON_SERVICE_URL = process.env.PYTHON_SERVICE_URL || "http://localhost:8000";

async function healthHandler(req, res) {
  try {
    const py = await axios.get(`${PYTHON_SERVICE_URL}/health`);

    // Pre-warm dashboard stats in background once Python service is awake
    statsRoutes.warmStatsCache().catch(() => {});

    res.json({
      node: "ok",
      python: py.data
    });
  } catch (error) {
    res.status(500).json({
      node: "ok",
      python: "unreachable"
    });
  }
}

app.get("/health", healthHandler);
app.get("/api/health", healthHandler);

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
  statsRoutes.warmStatsCache().catch(() => {});
});