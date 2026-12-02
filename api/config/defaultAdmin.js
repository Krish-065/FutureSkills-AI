const bcrypt = require("bcryptjs");
const User = require("../models/User");

const DEFAULT_ADMIN = {
  id: "000000000000000000000001",
  name: process.env.ADMIN_NAME || "FutureSkills Admin",
  email: (process.env.ADMIN_EMAIL || "admin@futureskills.ai").trim().toLowerCase(),
  password: process.env.ADMIN_PASSWORD || "admin123",
};

/**
 * Ensures the default admin user exists in MongoDB for non-signup logins.
 */
async function seedDefaultAdmin() {
  try {
    const existing = await User.findOne({ email: DEFAULT_ADMIN.email })
      .select("_id")
      .lean();
    if (existing) return existing._id.toString();

    const hashedPassword = await bcrypt.hash(DEFAULT_ADMIN.password, 10);
    const created = await User.create({
      name: DEFAULT_ADMIN.name,
      email: DEFAULT_ADMIN.email,
      password: hashedPassword,
    });
    return created._id.toString();
  } catch (error) {
    if (error.code === 11000) {
      const existing = await User.findOne({ email: DEFAULT_ADMIN.email })
        .select("_id")
        .lean();
      return existing ? existing._id.toString() : DEFAULT_ADMIN.id;
    }
    console.error("Default admin seed skipped:", error.message);
    return DEFAULT_ADMIN.id;
  }
}

module.exports = {
  DEFAULT_ADMIN,
  seedDefaultAdmin,
};

