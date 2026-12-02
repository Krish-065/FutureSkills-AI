import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  ReferenceLine
} from "recharts";

function formatValue(val, metric) {
  if (val == null || Number.isNaN(Number(val))) return "-";
  const num = Number(val);
  if (metric === "salary") {
    return `$${Math.round(num).toLocaleString()}`;
  }
  return num.toLocaleString(undefined, { maximumFractionDigits: 1 });
}

function formatAxisTick(val, metric) {
  const num = Number(val);
  if (metric === "salary") {
    return `$${Math.round(num / 1000)}k`;
  }
  return num.toLocaleString();
}

function TrendChart({ data, metric = "jobs", forecastStartDate }) {
  return (
    <div style={{ width: "100%", height: 370 }}>
      <ResponsiveContainer>
        <LineChart
          data={data}
          margin={{ top: 18, right: 28, left: 12, bottom: 8 }}
        >
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
          <XAxis
            dataKey="date"
            stroke="#64748b"
            tick={{ fontSize: 12 }}
            minTickGap={28}
          />
          <YAxis
            stroke="#64748b"
            tick={{ fontSize: 12 }}
            domain={["auto", "auto"]}
            padding={{ top: 18, bottom: 18 }}
            tickFormatter={(val) => formatAxisTick(val, metric)}
            width={metric === "salary" ? 64 : 48}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: "#0f172a",
              color: "#f8fafc",
              borderRadius: "10px",
              border: "1px solid #334155",
              boxShadow: "0 10px 25px rgba(15, 23, 42, 0.25)",
              fontSize: "13px"
            }}
            formatter={(val, name) => [formatValue(val, metric), name]}
          />
          <Legend wrapperStyle={{ paddingTop: "10px", fontSize: "13px" }} />
          {forecastStartDate && (
            <ReferenceLine
              x={forecastStartDate}
              stroke="#64748b"
              strokeDasharray="4 4"
              label={{
                value: "Forecast →",
                position: "insideTopRight",
                fill: "#475569",
                fontSize: 12,
                fontWeight: 600
              }}
            />
          )}
          <Line
            type="monotone"
            dataKey="value"
            stroke="#2563eb"
            strokeWidth={2.5}
            dot={false}
            activeDot={{ r: 5 }}
            name="Historical"
            connectNulls
          />
          <Line
            type="monotone"
            dataKey="forecast"
            stroke="#10b981"
            strokeWidth={2.5}
            strokeDasharray="6 4"
            dot={false}
            activeDot={{ r: 5 }}
            name="LR Forecast"
            connectNulls
          />
          <Line
            type="monotone"
            dataKey="forecast_rf"
            stroke="#8b5cf6"
            strokeWidth={2.5}
            strokeDasharray="4 4"
            dot={false}
            activeDot={{ r: 5 }}
            name="RF Forecast"
            connectNulls
          />
          <Line
            type="monotone"
            dataKey="upper"
            stroke="#94a3b8"
            strokeWidth={1.5}
            strokeDasharray="3 3"
            dot={false}
            name="LR Upper Bound (95% CI)"
            connectNulls
          />
          <Line
            type="monotone"
            dataKey="lower"
            stroke="#94a3b8"
            strokeWidth={1.5}
            strokeDasharray="3 3"
            dot={false}
            name="LR Lower Bound (95% CI)"
            connectNulls
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export default TrendChart;