const express = require("express");
const axios = require("axios");
const NodeCache = require("node-cache");

const auth = require("../middleware/auth");

const router = express.Router();
const PYTHON_SERVICE_URL = process.env.PYTHON_SERVICE_URL || "http://localhost:8000";

const cache = new NodeCache({
  stdTTL: 3600,
  checkperiod: 600
});

const inFlightRequests = new Map();

function fetchFromPython(cacheKey, endpointPath) {
  if (inFlightRequests.has(cacheKey)) {
    return inFlightRequests.get(cacheKey);
  }

  const requestPromise = axios
    .get(`${PYTHON_SERVICE_URL}${endpointPath}`)
    .then((response) => {
      cache.set(cacheKey, response.data);
      return response.data;
    })
    .finally(() => {
      inFlightRequests.delete(cacheKey);
    });

  inFlightRequests.set(cacheKey, requestPromise);
  return requestPromise;
}

async function handleCachedStats(req, res, cacheKey, endpointPath) {
  try {
    const cachedData = cache.get(cacheKey);
    if (cachedData) {
      return res.json({
        source: "cache",
        data: cachedData
      });
    }

    const data = await fetchFromPython(cacheKey, endpointPath);
    res.json({
      source: "database",
      data
    });
  } catch (error) {
    res.status(500).json({
      message: error.message
    });
  }
}

/**
 * Pre-warms primary dashboard endpoints in cache without blocking callers.
 */
async function warmStatsCache() {
  const targets = [
    ["summary", "/stats/summary"],
    ["top", "/stats/top"],
    ["forecast_jobs_14", "/stats/forecast?metric=jobs&horizon=14"],
    ["jobs_list", "/stats/jobs"],
  ];

  await Promise.allSettled(
    targets.map(([key, path]) =>
      cache.get(key) ? Promise.resolve() : fetchFromPython(key, path)
    )
  );
}

router.get("/summary", auth, (req, res) =>
  handleCachedStats(req, res, "summary", "/stats/summary")
);

router.get("/trend", auth, (req, res) =>
  handleCachedStats(req, res, "trend", "/stats/trend")
);

router.get("/top", auth, (req, res) =>
  handleCachedStats(req, res, "top", "/stats/top")
);

router.get("/forecast", auth, (req, res) => {
  const { metric = "jobs", horizon = 14 } = req.query;
  const cacheKey = `forecast_${metric}_${horizon}`;
  return handleCachedStats(
    req,
    res,
    cacheKey,
    `/stats/forecast?metric=${encodeURIComponent(metric)}&horizon=${encodeURIComponent(horizon)}`
  );
});

router.get("/jobs", auth, (req, res) =>
  handleCachedStats(req, res, "jobs_list", "/stats/jobs")
);

router.delete("/cache", auth, (req, res) => {
  cache.flushAll();

  res.json({
    message: "Cache Cleared Successfully"
  });
});

module.exports = router;
module.exports.warmStatsCache = warmStatsCache;