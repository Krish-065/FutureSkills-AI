import {
  BarChart,
  Bar,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  LabelList,
  ResponsiveContainer
} from "recharts";

const BAR_COLORS = ["#4f46e5", "#6366f1", "#3b82f6", "#0ea5e9", "#06b6d4"];

function SkillChart({ data, totalJobs = 0 }) {
  return (
    <div style={{ width: "100%", height: 350 }}>
      <ResponsiveContainer>
        <BarChart
          data={data}
          margin={{ top: 24, right: 24, left: 12, bottom: 8 }}
        >
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
          <XAxis dataKey="skill" stroke="#64748b" tick={{ fontSize: 13 }} />
          <YAxis
            stroke="#64748b"
            tick={{ fontSize: 12 }}
            domain={[0, (dataMax) => Math.ceil((dataMax || 1000) * 1.12)]}
            tickFormatter={(v) => v.toLocaleString()}
          />
          <Tooltip
            cursor={{ fill: "rgba(79, 70, 229, 0.06)" }}
            contentStyle={{
              backgroundColor: "#0f172a",
              color: "#f8fafc",
              borderRadius: "10px",
              border: "1px solid #334155",
              boxShadow: "0 10px 25px rgba(15, 23, 42, 0.25)",
              fontSize: "13px"
            }}
            formatter={(val) => {
              const num = Number(val);
              if (totalJobs > 0) {
                const pct = ((num / totalJobs) * 100).toFixed(1);
                return [`${num.toLocaleString()} postings (${pct}%)`, "Demand"];
              }
              return [`${num.toLocaleString()} postings`, "Demand"];
            }}
          />
          <Bar
            dataKey="count"
            name="Job Postings Count"
            radius={[8, 8, 0, 0]}
            maxBarSize={78}
          >
            {data.map((entry, idx) => (
              <Cell
                key={entry.skill || idx}
                fill={BAR_COLORS[idx % BAR_COLORS.length]}
              />
            ))}
            <LabelList
              dataKey="count"
              position="top"
              formatter={(v) => Number(v).toLocaleString()}
              style={{ fill: "#1e293b", fontSize: 12.5, fontWeight: 600 }}
            />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export default SkillChart;