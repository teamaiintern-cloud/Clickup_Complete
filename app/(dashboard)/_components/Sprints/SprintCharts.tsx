"use client";

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

export type VelocityDatum = {
  name: string;
  committed: number;
  completed: number;
};

export type BurndownDatum = {
  day: string;
  ideal: number;
  remaining: number;
  completed: number;
};

export default function SprintCharts({
  velocityData,
  burndownData,
}: {
  velocityData: VelocityDatum[];
  burndownData: BurndownDatum[];
}) {
  return (
    <div className="grid gap-4 lg:grid-cols-3" data-testid="sprint-charts">
      <div className="rounded-xl border border-cu-border bg-cu-surface p-3">
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-cu-text-muted">
          Burndown (Active Sprint)
        </h3>
        <div className="h-44 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={burndownData}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--cu-border)" />
              <XAxis dataKey="day" tick={{ fontSize: 10, fill: "var(--cu-text-muted)" }} />
              <YAxis tick={{ fontSize: 10, fill: "var(--cu-text-muted)" }} />
              <Tooltip
                contentStyle={{
                  background: "var(--cu-surface)",
                  border: "1px solid var(--cu-border)",
                  borderRadius: 8,
                  fontSize: 12,
                }}
              />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Line type="monotone" dataKey="ideal" name="Ideal" stroke="#94A3B8" strokeDasharray="4 4" dot={false} />
              <Line type="monotone" dataKey="remaining" name="Remaining" stroke="#5F55EE" strokeWidth={2} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="rounded-xl border border-cu-border bg-cu-surface p-3">
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-cu-text-muted">
          Burnup Progress
        </h3>
        <div className="h-44 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={burndownData}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--cu-border)" />
              <XAxis dataKey="day" tick={{ fontSize: 10, fill: "var(--cu-text-muted)" }} />
              <YAxis tick={{ fontSize: 10, fill: "var(--cu-text-muted)" }} />
              <Tooltip
                contentStyle={{
                  background: "var(--cu-surface)",
                  border: "1px solid var(--cu-border)",
                  borderRadius: 8,
                  fontSize: 12,
                }}
              />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Area type="monotone" dataKey="completed" name="Completed pts" stroke="#10B981" fill="#10B98133" strokeWidth={2} />
              <Area type="monotone" dataKey="remaining" name="Remaining pts" stroke="#F59E0B" fill="#F59E0B22" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="rounded-xl border border-cu-border bg-cu-surface p-3">
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-cu-text-muted">
          Velocity Across Sprints
        </h3>
        <div className="h-44 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={velocityData}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--cu-border)" />
              <XAxis dataKey="name" tick={{ fontSize: 10, fill: "var(--cu-text-muted)" }} />
              <YAxis tick={{ fontSize: 10, fill: "var(--cu-text-muted)" }} />
              <Tooltip
                contentStyle={{
                  background: "var(--cu-surface)",
                  border: "1px solid var(--cu-border)",
                  borderRadius: 8,
                  fontSize: 12,
                }}
              />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="committed" name="Committed" fill="#94A3B8" radius={[4, 4, 0, 0]} />
              <Bar dataKey="completed" name="Completed" fill="#5F55EE" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
