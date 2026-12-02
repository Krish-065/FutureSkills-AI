import csv
import os
import time
from collections import Counter, defaultdict
from threading import Lock

import numpy as np
from fastapi import APIRouter
from pymongo.errors import PyMongoError
from sklearn.ensemble import RandomForestRegressor
from sklearn.linear_model import LinearRegression
from sklearn.metrics import mean_absolute_percentage_error, mean_squared_error

from db import db

router = APIRouter()

jobs = db["jobs"]

_CACHE_TTL_SECONDS = 3600
_MONGO_RETRY_COOLDOWN_SECONDS = 60
_cache = {}
_cache_lock = Lock()
_csv_records_cache = None
_mongo_down_until = 0.0


def _mongo_should_try():
    return time.monotonic() >= _mongo_down_until


def _mark_mongo_down():
    global _mongo_down_until
    _mongo_down_until = time.monotonic() + _MONGO_RETRY_COOLDOWN_SECONDS

_CSV_PATH = os.path.join(
    os.path.dirname(__file__), "..", "data", "processed", "clean_jobs.csv"
)


def _convert_csv_value(val):
    if val == "":
        return None
    try:
        return int(val)
    except ValueError:
        try:
            return float(val)
        except ValueError:
            return val


def _load_csv_records():
    global _csv_records_cache
    if _csv_records_cache is not None:
        return _csv_records_cache

    records = []
    if os.path.exists(_CSV_PATH):
        with open(_CSV_PATH, mode="r", encoding="utf-8") as f:
            for row in csv.DictReader(f):
                records.append({k: _convert_csv_value(v) for k, v in row.items()})
    _csv_records_cache = records
    return records


def _get_cached(key, loader):
    now = time.monotonic()
    with _cache_lock:
        entry = _cache.get(key)
        if entry and (now - entry["ts"]) < _CACHE_TTL_SECONDS:
            return entry["value"]

    value = loader()
    with _cache_lock:
        _cache[key] = {"ts": time.monotonic(), "value": value}
    return value


def _compute_summary_from_csv():
    records = _load_csv_records()
    if not records:
        return {"total_jobs": 0, "avg_salary": 0, "top_country": "N/A", "top_role": "N/A"}

    salaries = [r["salary"] for r in records if r.get("salary") is not None]
    country_counts = Counter(r.get("country") for r in records if r.get("country"))
    role_counts = Counter(r.get("job_title") for r in records if r.get("job_title"))

    return {
        "total_jobs": len(records),
        "avg_salary": round(sum(salaries) / len(salaries), 2) if salaries else 0,
        "top_country": country_counts.most_common(1)[0][0] if country_counts else "N/A",
        "top_role": role_counts.most_common(1)[0][0] if role_counts else "N/A",
    }


def _compute_summary():
    if not _mongo_should_try():
        return _compute_summary_from_csv()
    try:
        pipeline = [
            {
                "$facet": {
                    "overall": [
                        {
                            "$group": {
                                "_id": None,
                                "total_jobs": {"$sum": 1},
                                "avg_salary": {"$avg": "$salary"},
                            }
                        }
                    ],
                    "top_country": [
                        {"$group": {"_id": "$country", "count": {"$sum": 1}}},
                        {"$sort": {"count": -1}},
                        {"$limit": 1},
                    ],
                    "top_role": [
                        {"$group": {"_id": "$job_title", "count": {"$sum": 1}}},
                        {"$sort": {"count": -1}},
                        {"$limit": 1},
                    ],
                }
            }
        ]

        facet_res = list(jobs.aggregate(pipeline))
        facet = facet_res[0] if facet_res else {}
        overall = facet.get("overall", [])
        if not overall:
            return _compute_summary_from_csv()

        top_country = facet.get("top_country", [])
        top_role = facet.get("top_role", [])
        raw_avg = overall[0].get("avg_salary")

        return {
            "total_jobs": overall[0]["total_jobs"],
            "avg_salary": round(raw_avg, 2) if raw_avg is not None else 0,
            "top_country": top_country[0]["_id"] if top_country else "N/A",
            "top_role": top_role[0]["_id"] if top_role else "N/A",
        }
    except PyMongoError:
        _mark_mongo_down()
        return _compute_summary_from_csv()


@router.get("/summary")
def get_summary():
    return _get_cached("summary", _compute_summary)


def _compute_trend_from_csv():
    counts = Counter(
        r.get("job_posting_year")
        for r in _load_csv_records()
        if r.get("job_posting_year") is not None
    )
    return [{"year": year, "jobs": counts[year]} for year in sorted(counts)]


def _compute_trend():
    if not _mongo_should_try():
        return _compute_trend_from_csv()
    try:
        pipeline = [
            {
                "$group": {
                    "_id": "$job_posting_year",
                    "jobs": {"$sum": 1},
                }
            },
            {"$sort": {"_id": 1}},
        ]
        result = list(jobs.aggregate(pipeline))
        if not result:
            return _compute_trend_from_csv()
        return [{"year": item["_id"], "jobs": item["jobs"]} for item in result]
    except PyMongoError:
        _mark_mongo_down()
        return _compute_trend_from_csv()


@router.get("/trend")
def get_trend():
    return _get_cached("trend", _compute_trend)


_SKILL_FIELDS = [
    ("Python", "skills_python"),
    ("SQL", "skills_sql"),
    ("Machine Learning", "skills_ml"),
    ("Deep Learning", "skills_deep_learning"),
    ("Cloud", "skills_cloud"),
]


def _compute_top_skills_from_csv():
    records = _load_csv_records()
    result = [
        {
            "skill": label,
            "count": sum(1 for r in records if r.get(field) == 1),
        }
        for label, field in _SKILL_FIELDS
    ]
    result.sort(key=lambda x: x["count"], reverse=True)
    return result


def _compute_top_skills():
    if not _mongo_should_try():
        return _compute_top_skills_from_csv()
    try:
        pipeline = [
            {
                "$group": {
                    "_id": None,
                    **{
                        label: {"$sum": {"$cond": [{"$eq": [f"${field}", 1]}, 1, 0]}}
                        for label, field in _SKILL_FIELDS
                    },
                }
            }
        ]
        agg = list(jobs.aggregate(pipeline))
        if not agg:
            return _compute_top_skills_from_csv()

        counts = agg[0]
        result = [
            {"skill": label, "count": int(counts.get(label, 0))}
            for label, _ in _SKILL_FIELDS
        ]
        result.sort(key=lambda x: x["count"], reverse=True)
        return result
    except PyMongoError:
        _mark_mongo_down()
        return _compute_top_skills_from_csv()


@router.get("/top")
def get_top_skills():
    return _get_cached("top", _compute_top_skills)


def _compute_jobs():
    if not _mongo_should_try():
        return _load_csv_records()[:50]
    try:
        data = list(jobs.find({}, {"_id": 0}).limit(50))
        return data if data else _load_csv_records()[:50]
    except PyMongoError:
        _mark_mongo_down()
        return _load_csv_records()[:50]


@router.get("/jobs")
def get_jobs():
    return _get_cached("jobs", _compute_jobs)


def _aggregate_monthly_from_csv():
    buckets = defaultdict(lambda: {"jobs": 0, "salary_sum": 0.0, "salary_n": 0, "job_openings": 0})
    for r in _load_csv_records():
        year = r.get("job_posting_year")
        month = r.get("job_posting_month")
        if year is None or month is None:
            continue
        b = buckets[(year, month)]
        b["jobs"] += 1
        if r.get("salary") is not None:
            b["salary_sum"] += float(r["salary"])
            b["salary_n"] += 1
        if r.get("job_openings") is not None:
            b["job_openings"] += r["job_openings"]

    return [
        {
            "_id": {"year": year, "month": month},
            "jobs": b["jobs"],
            "salary": (b["salary_sum"] / b["salary_n"]) if b["salary_n"] else 0.0,
            "job_openings": b["job_openings"],
        }
        for (year, month), b in buckets.items()
    ]


def _compute_forecast(metric: str = "jobs", horizon: int = 14):
    if not _mongo_should_try():
        results = _aggregate_monthly_from_csv()
    else:
        try:
            pipeline = [
                {
                    "$group": {
                        "_id": {
                            "year": "$job_posting_year",
                            "month": "$job_posting_month"
                        },
                        "jobs": {"$sum": 1},
                        "salary": {"$avg": "$salary"},
                        "job_openings": {"$sum": "$job_openings"}
                    }
                }
            ]
            results = list(jobs.aggregate(pipeline))
            if not results:
                results = _aggregate_monthly_from_csv()
        except PyMongoError:
            _mark_mongo_down()
            results = _aggregate_monthly_from_csv()

    results_sorted = sorted(results, key=lambda x: (x["_id"]["year"], x["_id"]["month"]))

    if len(results_sorted) < 10:
        return {"error": "Not enough data for forecasting"}

    data = []
    for idx, r in enumerate(results_sorted):
        year = r["_id"]["year"]
        month = r["_id"]["month"]

        if metric == "salary":
            val = r["salary"]
        elif metric == "job_openings":
            val = r["job_openings"]
        else:
            val = r["jobs"]

        data.append({
            "index": idx,
            "date": f"{year}-{month:02d}",
            "value": float(val) if val is not None else 0.0
        })

    X = np.array([item["index"] for item in data]).reshape(-1, 1)
    y = np.array([item["value"] for item in data])

    split_idx = len(data) - 6
    X_train, X_test = X[:split_idx], X[split_idx:]
    y_train, y_test = y[:split_idx], y[split_idx:]

    # 1. Linear Regression
    model = LinearRegression()
    model.fit(X_train, y_train)
    y_pred_test = model.predict(X_test)
    rmse = float(np.sqrt(mean_squared_error(y_test, y_pred_test)))
    mape = float(mean_absolute_percentage_error(y_test, y_pred_test)) * 100

    model_full = LinearRegression()
    model_full.fit(X, y)
    y_pred_full = model_full.predict(X)
    residuals = y - y_pred_full
    std_err = float(np.std(residuals))

    # 2. Random Forest Regressor
    model_rf = RandomForestRegressor(n_estimators=100, random_state=42)
    model_rf.fit(X_train, y_train)
    y_pred_test_rf = model_rf.predict(X_test)
    rmse_rf = float(np.sqrt(mean_squared_error(y_test, y_pred_test_rf)))
    mape_rf = float(mean_absolute_percentage_error(y_test, y_pred_test_rf)) * 100

    model_full_rf = RandomForestRegressor(n_estimators=100, random_state=42)
    model_full_rf.fit(X, y)
    y_pred_full_rf = model_full_rf.predict(X)
    residuals_rf = y - y_pred_full_rf
    std_err_rf = float(np.std(residuals_rf))

    last_idx = data[-1]["index"]
    last_year = results_sorted[-1]["_id"]["year"]
    last_month = results_sorted[-1]["_id"]["month"]

    future_indices = np.array([[last_idx + i] for i in range(1, horizon + 1)])
    preds_lr = np.maximum(0.0, model_full.predict(future_indices))
    preds_rf = np.maximum(0.0, model_full_rf.predict(future_indices))

    forecast_data = []
    forecast_data_rf = []
    curr_year = last_year
    curr_month = last_month

    for i in range(horizon):
        curr_month += 1
        if curr_month > 12:
            curr_month = 1
            curr_year += 1

        date_str = f"{curr_year}-{curr_month:02d}"

        pred_val = float(preds_lr[i])
        forecast_data.append({
            "date": date_str,
            "value": round(pred_val, 2),
            "lower": round(max(0.0, pred_val - 1.96 * std_err), 2),
            "upper": round(pred_val + 1.96 * std_err, 2)
        })

        pred_val_rf = float(preds_rf[i])
        forecast_data_rf.append({
            "date": date_str,
            "value": round(pred_val_rf, 2),
            "lower": round(max(0.0, pred_val_rf - 1.96 * std_err_rf), 2),
            "upper": round(pred_val_rf + 1.96 * std_err_rf, 2)
        })

    historical_data = [{
        "date": item["date"],
        "value": round(item["value"], 2)
    } for item in data]

    return {
        "historical": historical_data,
        "forecast": forecast_data,
        "forecast_rf": forecast_data_rf,
        "metadata": {
            "model_type": "Linear Regression",
            "rmse": round(rmse, 2),
            "mape": f"{round(mape, 2)}%"
        },
        "metadata_rf": {
            "model_type": "Random Forest Regressor",
            "rmse": round(rmse_rf, 2),
            "mape": f"{round(mape_rf, 2)}%"
        }
    }


@router.get("/forecast")
def get_forecast(metric: str = "jobs", horizon: int = 14):
    return _get_cached(
        f"forecast_{metric}_{horizon}",
        lambda: _compute_forecast(metric, horizon),
    )


def warm_cache():
    """Pre-compute primary dashboard stats in background on service startup."""
    loaders = [
        ("summary", _compute_summary),
        ("top", _compute_top_skills),
        ("jobs", _compute_jobs),
        ("forecast_jobs_14", lambda: _compute_forecast("jobs", 14)),
    ]
    for key, loader in loaders:
        try:
            _get_cached(key, loader)
        except Exception:
            pass