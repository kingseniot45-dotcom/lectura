import React, { useCallback, useEffect, useState } from 'react';
import { Activity, CheckCircle2, Flag, RefreshCw } from 'lucide-react';
import type {
  ActivityEntry,
  AdminStatsSummary,
  ServerPublicConfig,
  WrongAnswerReport,
} from '../types';
import { parseJsonSafe } from '../../utils/http';

interface AdminInsightsPanelProps {
  onNotify: (msg: string) => void;
}

export const AdminInsightsPanel: React.FC<AdminInsightsPanelProps> = ({ onNotify }) => {
  const [stats, setStats] = useState<AdminStatsSummary | null>(null);
  const [activity, setActivity] = useState<ActivityEntry[]>([]);
  const [reports, setReports] = useState<WrongAnswerReport[]>([]);
  const [config, setConfig] = useState<ServerPublicConfig | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  const loadInsights = useCallback(async () => {
    setIsLoading(true);
    setError('');
    try {
      const [statsRes, configRes] = await Promise.all([
        fetch('/api/admin/stats'),
        fetch('/api/config'),
      ]);
      const statsData = await parseJsonSafe<{
        stats?: AdminStatsSummary;
        recentActivity?: ActivityEntry[];
        wrongAnswerReports?: WrongAnswerReport[];
        error?: string;
      }>(statsRes);

      if (!statsRes.ok || !statsData.stats) {
        throw new Error(statsData.error || 'Could not load admin stats.');
      }

      setStats(statsData.stats);
      setActivity(statsData.recentActivity || []);
      setReports(statsData.wrongAnswerReports || []);

      if (configRes.ok) {
        const cfg = await parseJsonSafe<ServerPublicConfig>(configRes);
        setConfig(cfg);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load workspace insights.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadInsights();
  }, [loadInsights]);

  const handleToggleReportStatus = async (report: WrongAnswerReport) => {
    const nextStatus = report.status === 'Open' ? 'Reviewed' : 'Open';
    try {
      const res = await fetch(`/api/wrong-answer-reports/${encodeURIComponent(report.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!res.ok) throw new Error('Failed to update report status.');
      setReports((prev) =>
        prev.map((r) => (r.id === report.id ? { ...r, status: nextStatus } : r))
      );
      onNotify(`Report marked as ${nextStatus}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Update failed.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header + Refresh */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
            Activity Log, Wrong-Answer Reports &amp; Admin Stats
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Live metrics computed from your workspace store
            {config ? ` · AI Tutor ${config.aiConfigured ? 'Ready' : 'Key Required'} · PWA Active` : ''}
          </p>
        </div>

        <button
          type="button"
          onClick={loadInsights}
          disabled={isLoading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap self-start sm:self-auto"
        >
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{isLoading ? 'Refreshing...' : 'Refresh Stats'}</span>
        </button>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg border border-rose-500/30 bg-rose-500/10 text-xs text-rose-600 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* 4-column KPI Strip */}
      {stats && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] p-4 space-y-1">
            <div className="text-xs text-slate-500 dark:text-slate-400">Lectures &amp; Events</div>
            <div className="font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {stats.totalLectures} / {stats.totalEvents}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Scheduled courses · events</div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] p-4 space-y-1">
            <div className="text-xs text-slate-500 dark:text-slate-400">Quiz Mastery</div>
            <div className="font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {stats.masteredCards}/{stats.totalCards}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {stats.averageQuizScore !== null ? `${stats.averageQuizScore}% avg across ${stats.totalQuizAttempts} runs` : 'No attempts yet'}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] p-4 space-y-1">
            <div className="text-xs text-slate-500 dark:text-slate-400">Wrong-Answer Flags</div>
            <div className="font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {stats.openWrongAnswerReports} open
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {stats.totalWrongAnswerReports} total card reports
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] p-4 space-y-1">
            <div className="text-xs text-slate-500 dark:text-slate-400">Activity &amp; Feedback</div>
            <div className="font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {stats.recentActivityCount} / {stats.totalFeedbackTickets}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Logged actions · admin tickets</div>
          </div>
        </div>
      )}

      {/* Two-Column Breakdown: Wrong Answer Reports + Activity Log */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Flag className="w-4 h-4 text-amber-500" aria-hidden="true" />
              <span>Wrong-Answer Reports</span>
            </h3>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {reports.length}
            </span>
          </div>

          {reports.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
              No wrong-answer reports yet. Use &ldquo;Report Wrong Answer&rdquo; on any quiz card to flag an item.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[420px] overflow-y-auto">
              {reports.map((rep) => (
                <div key={rep.id} className="p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs font-mono">
                    <span className="text-sky-600 dark:text-sky-400">
                      {rep.courseCode} · {rep.deckTitle}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleToggleReportStatus(rep)}
                      className={`inline-flex items-center gap-1 font-medium ${
                        rep.status === 'Reviewed'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{rep.status}</span>
                    </button>
                  </div>
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {rep.question}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    Reason: {rep.reason}
                    {rep.suggestedAnswer ? ` · Suggested: ${rep.suggestedAnswer}` : ''}
                  </p>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-500">
                    {new Date(rep.createdAt).toLocaleString()}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Activity className="w-4 h-4 text-sky-500" aria-hidden="true" />
              <span>Recent Study &amp; Tutor Activity</span>
            </h3>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {activity.length}
            </span>
          </div>

          {activity.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
              Activity entries appear as you run AI explanations, Course Q&amp;A, quizzes, and reports.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[420px] overflow-y-auto">
              {activity.map((entry) => (
                <div key={entry.id} className="p-4 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs font-mono text-slate-500 dark:text-slate-400">
                    <span className="text-sky-600 dark:text-sky-400">
                      {entry.type.replace(/_/g, ' ')}
                    </span>
                    <span className="tabular-nums">
                      {new Date(entry.createdAt).toLocaleTimeString(undefined, {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <div className="text-sm text-slate-900 dark:text-slate-100">
                    {entry.summary}
                  </div>
                  {entry.courseCode && (
                    <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
                      {entry.courseCode}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
