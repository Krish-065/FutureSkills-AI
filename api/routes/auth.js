const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const auth = require("../middleware/auth");
const User = require("../models/User");
const { DEFAULT_ADMIN, seedDefaultAdmin } = require("../config/defaultAdmin");

const router = express.Router();

function signToken(userId) {
  return jwt.sign(
    { id: userId },
    process.env.JWT_SECRET,
    { expiresIn: "7d" }
  );
}

// ====================
// SIGNUP
// ====================

router.post("/signup", async (req, res) => {
  try {
    const { name, password } = req.body;
    const email = typeof req.body.email === "string"
      ? req.body.email.trim().toLowerCase()
      : "";

    if (!name || !email || !password) {
      return res.status(400).json({
        message: "Name, email, and password are required"
      });
    }

    const existingUser = await User.findOne({ email }).select("_id").lean();

    if (existingUser) {
      return res.status(400).json({
        message: "User already exists"
      });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const user = await User.create({
      name,
      email,
      password: hashedPassword
    });

    res.status(201).json({
      message: "User created",
      userId: user._id
    });
  } catch (error) {
    res.status(500).json({
      message: error.message
    });
  }
});

// ====================
// LOGIN
// ====================

router.post("/login", async (req, res) => {
  try {
    const email = typeof req.body.email === "string"
      ? req.body.email.trim().toLowerCase()
      : "";
    const password = typeof req.body.password === "string"
      ? req.body.password
      : "";

    if (!email || !password) {
      return res.status(400).json({
        message: "Email and password are required"
      });
    }

    // Fast path for the default admin account so login never stalls on cold DB/bcrypt
    if (email === DEFAULT_ADMIN.email) {
      if (password !== DEFAULT_ADMIN.password) {
        return res.status(400).json({
          message: "Invalid password"
        });
      }

      let userId = DEFAULT_ADMIN.id;
      if (mongoose.connection.readyState === 1) {
        const existing = await User.findOne({ email }).select("_id").lean();
        if (existing) {
          userId = existing._id.toString();
        } else {
          seedDefaultAdmin().catch(() => {});
        }
      }

      return res.json({
        message: "Login successful",
        token: signToken(userId)
      });
    }

    if (mongoose.connection.readyState !== 1) {
      return res.status(503).json({
        message: "Database is still connecting. Please try again in a moment."
      });
    }

    const user = await User.findOne({ email }).select("_id password").lean();

    if (!user) {
      return res.status(400).json({
        message: "Invalid email"
      });
    }

    const isMatch = await bcrypt.compare(password, user.password);

    if (!isMatch) {
      return res.status(400).json({
        message: "Invalid password"
      });
    }

    res.json({
      message: "Login successful",
      token: signToken(user._id)
    });
  } catch (error) {
    res.status(500).json({
      message: error.message
    });
  }
});

router.get("/me", auth, async (req, res) => {
  try {
    if (req.user.id === DEFAULT_ADMIN.id) {
      return res.json({
        _id: DEFAULT_ADMIN.id,
        name: DEFAULT_ADMIN.name,
        email: DEFAULT_ADMIN.email
      });
    }

    const user = await User.findById(req.user.id).select("-password").lean();

    res.json(user);
  } catch (error) {
    res.status(500).json({
      message: error.message
    });
  }
});

module.exports = router;