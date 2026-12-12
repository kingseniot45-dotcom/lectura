import React, { useState } from 'react';
import {
  Activity,
  Bell,
  Download,
  Lock,
  Mail,
  MessageSquare,
  Moon,
  Phone,
  Send,
  Shield,
  Sun,
  Trash2,
  Volume2,
} from 'lucide-react';
import type {
  AppSettings,
  CalendarProvider,
  FeedbackCategory,
  FeedbackPriority,
  FeedbackTicket,
  SettingsSectionId,
  WorkspaceState,
} from '../types';
import { playReminderTone } from '../utils/sound';
import { parseJsonSafe } from '../utils/http';
import { AdminInsightsPanel } from '../added-parts/admin/AdminInsightsPanel';
import { PWAInstallButton } from '../added-parts/pwa/PWAInstallBanner';

interface SettingsViewProps {
  workspace: WorkspaceState;
  activeSection: SettingsSectionId;
  onChangeSection: (section: SettingsSectionId) => void;
  onUpdateSettings: (next: AppSettings) => void;
  onSubmitFeedback: (ticket: FeedbackTicket) => void;
  onEraseAllData: () => Promise<void>;
  onNotify: (msg: string) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  workspace,
  activeSection,
  onChangeSection,
  onUpdateSettings,
  onSubmitFeedback,
  onEraseAllData,
  onNotify,
}) => {
  const { settings, feedback } = workspace;
  const [confirmErase, setConfirmErase] = useState(false);
  const [notifPermission, setNotifPermission] = useState<string>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );

  // Feedback Form State
  const [fbCategory, setFbCategory] = useState<FeedbackCategory>('Bug Report');
  const [fbPriority, setFbPriority] = useState<FeedbackPriority>('Normal');
  const [fbSubject, setFbSubject] = useState('');
  const [fbMessage, setFbMessage] = useState('');
  const [fbEmail, setFbEmail] = useState('');
  const [attachDiagnostics, setAttachDiagnostics] = useState(false);
  const [isSendingFeedback, setIsSendingFeedback] = useState(false);
  const [feedbackError, setFeedbackError] = useState('');

  const updateNotifications = (patch: Partial<AppSettings['notifications']>) => {
    onUpdateSettings({
      ...settings,
      notifications: { ...settings.notifications, ...patch },
    });
  };

  const updatePrivacy = (patch: Partial<AppSettings['privacy']>) => {
    onUpdateSettings({
      ...settings,
      privacy: { ...settings.privacy, ...patch },
    });
  };

  const handleToggleBrowserNotifications = async () => {
    if (typeof Notification === 'undefined') {
      onNotify('Browser notifications are not supported in this browser.');
      return;
    }
    if (!settings.notifications.browserNotifications) {
      const perm = await Notification.requestPermission();
      setNotifPermission(perm);
      if (perm === 'granted') {
        updateNotifications({ browserNotifications: true });
        onNotify('Desktop reminder notifications enabled');
      } else {
        updateNotifications({ browserNotifications: false });
        onNotify('Notification permission was not granted by the browser.');
      }
    } else {
      updateNotifications({ browserNotifications: false });
      onNotify('Desktop reminder notifications turned off');
    }
  };

  const handleExportWorkspaceJson = () => {
    const blob = new Blob([JSON.stringify(workspace, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lectura-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    onNotify('Exported complete workspace backup (JSON)');
  };

  const handleSendFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedbackError('');
    if (!fbSubject.trim() || !fbMessage.trim()) {
      setFeedbackError('Please provide both a subject and message for the system administrators.');
      return;
    }

    const diagnosticsText =
      attachDiagnostics && !settings.privacy.anonymousFeedback
        ? `Theme=${settings.theme}; Viewport=${window.innerWidth}x${window.innerHeight}; LocalOnly=${settings.privacy.localOnlyMode}`
        : undefined;

    setIsSendingFeedback(true);
    try {
      const res = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: fbCategory,
          priority: fbPriority,
          subject: fbSubject.trim(),
          message: fbMessage.trim(),
          contactEmail: settings.privacy.anonymousFeedback ? undefined : fbEmail.trim() || undefined,
          anonymous: settings.privacy.anonymousFeedback,
          diagnostics: diagnosticsText,
        }),
      });

      const data = await parseJsonSafe<{ ticket?: FeedbackTicket; error?: string }>(res);
      if (!res.ok || !data.ticket) {
        throw new Error(data.error || 'Failed to submit feedback.');
      }

      onSubmitFeedback(data.ticket);
      setFbSubject('');
      setFbMessage('');
      onNotify(`Feedback ${data.ticket.id} logged for system administrator review`);
    } catch (err) {
      setFeedbackError(err instanceof Error ? err.message : 'Unable to send feedback.');
    } finally {
      setIsSendingFeedback(false);
    }
  };

  const adminEmail = settings.adminContactEmail || 'kingseniot45@gmail.com';
  const adminPhone = settings.adminContactPhone || '+233539544764';
  const whatsappDigits = adminPhone.replace(/\D/g, '');

  const mailtoHref = `mailto:${encodeURIComponent(adminEmail)}?subject=${encodeURIComponent(
    `[Lectura ${fbCategory}] ${fbSubject || 'Feedback'}`
  )}&body=${encodeURIComponent(fbMessage)}`;

  const whatsappHref = `https://wa.me/${whatsappDigits}?text=${encodeURIComponent(
    `[Lectura ${fbCategory} - ${fbPriority}] ${fbSubject ? `${fbSubject}: ` : ''}${fbMessage}`.trim()
  )}`;

  const telHref = `tel:${adminPhone}`;

  return (
    <section aria-labelledby="settings-heading" className="space-y-6">
      {/* Header */}
      <div className="pb-6 border-b border-slate-200 dark:border-slate-800/80 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <h1 id="settings-heading" className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Settings, Privacy & Admin Feedback
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Configure dark-mode readability, notification preferences, data privacy controls, and direct administrator feedback.
          </p>
        </div>
        <PWAInstallButton />
      </div>

      {/* Settings Sub-Navigation */}
      <div
        role="tablist"
        aria-label="Settings sections"
        className="inline-flex flex-wrap p-1 rounded-lg bg-slate-100 dark:bg-[#131924] border border-slate-200 dark:border-slate-800 gap-1"
      >
        {(
          [
            { id: 'preferences', label: 'Appearance & Notifications', icon: Bell },
            { id: 'privacy', label: 'Privacy Options', icon: Shield },
            { id: 'feedback', label: 'Feedback & Bug Reports', icon: MessageSquare },
            { id: 'insights', label: 'Activity & Admin Stats', icon: Activity },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeSection === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChangeSection(tab.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-white dark:bg-[#1E2636] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* SECTION 1: APPEARANCE & NOTIFICATION PREFERENCES */}
      {activeSection === 'preferences' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Appearance & Readability */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] p-6 space-y-5">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Dark Mode & Readability
            </h2>

            <div className="space-y-2">
              <span className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Interface Theme
              </span>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'dark', label: 'Dark Mode', icon: Moon },
                    { id: 'high-contrast', label: 'High Contrast', icon: Moon },
                    { id: 'light', label: 'Light Mode', icon: Sun },
                  ] as const
                ).map((opt) => {
                  const Icon = opt.icon;
                  const active = settings.theme === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        onUpdateSettings({ ...settings, theme: opt.id });
                        onNotify(`Theme set to ${opt.label}`);
                      }}
                      className={`flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg text-xs font-medium border transition-colors ${
                        active
                          ? 'bg-sky-600 border-sky-500 text-white'
                          : 'bg-slate-50 dark:bg-[#0B0F17] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  Reading Text Scale
                </label>
                <select
                  value={settings.fontScale}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      fontScale: e.target.value as AppSettings['fontScale'],
                    })
                  }
                  className="w-full px-3 py-2 rounded-lg text-sm bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
                >
                  <option value="compact">Compact (14px)</option>
                  <option value="standard">Standard (15px)</option>
                  <option value="comfortable">Comfortable (17px)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  Default Calendar Target
                </label>
                <select
                  value={settings.defaultCalendarProvider}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      defaultCalendarProvider: e.target.value as CalendarProvider,
                    })
                  }
                  className="w-full px-3 py-2 rounded-lg text-sm bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
                >
                  <option value="ics">Device Calendar (.ics)</option>
                  <option value="outlook_live">Outlook Web (Personal)</option>
                  <option value="outlook_365">Outlook 365 (University)</option>
                  <option value="google">Google Calendar</option>
                </select>
              </div>
            </div>

            <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <label className="flex items-center justify-between gap-4 cursor-pointer">
                <div>
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    Show Weekends on Timetable
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Display Saturday and Sunday columns in the weekly grid
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={settings.showWeekends}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, showWeekends: e.target.checked })
                  }
                  className="w-4 h-4 rounded border-slate-400 text-sky-600 focus:ring-sky-500"
                />
              </label>

              <label className="flex items-center justify-between gap-4 cursor-pointer">
                <div>
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    Reduce Motion
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Minimize transitions and animations across cards and modals
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={settings.reduceMotion}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, reduceMotion: e.target.checked })
                  }
                  className="w-4 h-4 rounded border-slate-400 text-sky-600 focus:ring-sky-500"
                />
              </label>
            </div>
          </div>

          {/* Reminder & Notification Preferences */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] p-6 space-y-5">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Reminder & Notification Preferences
            </h2>

            <div className="space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    Desktop Browser Notifications
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Permission status: <span className="font-mono">{notifPermission}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleToggleBrowserNotifications}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                    settings.notifications.browserNotifications
                      ? 'bg-sky-600 border-sky-500 text-white'
                      : 'bg-slate-50 dark:bg-[#0B0F17] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {settings.notifications.browserNotifications ? 'Enabled' : 'Enable'}
                </button>
              </div>

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
                <label className="flex items-center justify-between gap-4 cursor-pointer">
                  <div>
                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      Reminder Alert Sound
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      Play an audible chime when a lecture, event, or quiz reminder triggers
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.notifications.soundEnabled}
                    onChange={(e) => updateNotifications({ soundEnabled: e.target.checked })}
                    className="w-4 h-4 rounded border-slate-400 text-sky-600 focus:ring-sky-500"
                  />
                </label>

                <div className="flex items-center gap-2.5">
                  <select
                    disabled={!settings.notifications.soundEnabled}
                    value={settings.notifications.soundTone}
                    onChange={(e) =>
                      updateNotifications({
                        soundTone: e.target.value as AppSettings['notifications']['soundTone'],
                      })
                    }
                    className="flex-1 px-3 py-2 rounded-lg text-sm bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 disabled:opacity-50"
                  >
                    <option value="chime">Dual-Note Chime (D5–A5)</option>
                    <option value="bell">Bright Bell (E5–B5)</option>
                    <option value="soft">Soft Focus Tone (A4)</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => playReminderTone(settings.notifications.soundTone)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Preview</span>
                  </button>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Default Lead Timing
                  </label>
                  <select
                    value={settings.notifications.defaultLeadMinutes}
                    onChange={(e) =>
                      updateNotifications({ defaultLeadMinutes: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 rounded-lg text-sm bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
                  >
                    <option value={5}>5 minutes prior</option>
                    <option value={10}>10 minutes prior</option>
                    <option value={15}>15 minutes prior</option>
                    <option value={30}>30 minutes prior</option>
                    <option value={60}>1 hour prior</option>
                  </select>
                </div>

                <div>
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    <input
                      type="checkbox"
                      checked={settings.notifications.quietHoursEnabled}
                      onChange={(e) =>
                        updateNotifications({ quietHoursEnabled: e.target.checked })
                      }
                      className="rounded border-slate-400 text-sky-600"
                    />
                    <span>Quiet Hours (Mute Sound)</span>
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="time"
                      disabled={!settings.notifications.quietHoursEnabled}
                      value={settings.notifications.quietStart}
                      onChange={(e) => updateNotifications({ quietStart: e.target.value })}
                      className="w-full px-2 py-2 rounded-lg text-xs font-mono bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 disabled:opacity-50"
                    />
                    <span className="text-xs text-slate-400">to</span>
                    <input
                      type="time"
                      disabled={!settings.notifications.quietHoursEnabled}
                      value={settings.notifications.quietEnd}
                      onChange={(e) => updateNotifications({ quietEnd: e.target.value })}
                      className="w-full px-2 py-2 rounded-lg text-xs font-mono bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 disabled:opacity-50"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 2: PRIVACY OPTIONS */}
      {activeSection === 'privacy' && (
        <div className="space-y-6">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] p-6 space-y-5">
            <div className="flex items-center gap-2.5">
              <Lock className="w-4 h-4 text-sky-500" aria-hidden="true" />
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Privacy & Data Control Options
              </h2>
            </div>

            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {(
                [
                  {
                    key: 'localOnlyMode',
                    title: 'Local-Only Storage Mode',
                    desc: 'Keep your timetable, quiz scores, and events exclusively in this browser without syncing to server storage.',
                    value: settings.privacy.localOnlyMode,
                  },
                  {
                    key: 'autoPurgeRawSlides',
                    title: 'Auto-Purge Uploaded Slide Files',
                    desc: 'Immediately discard raw PDF/image slide buffers after short quiz cards are extracted.',
                    value: settings.privacy.autoPurgeRawSlides,
                  },
                  {
                    key: 'aiProcessingConsent',
                    title: 'Allow AI Slide-to-Quiz Extraction',
                    desc: 'Send uploaded slide text/pages to the server AI generator to create short quiz cards. Turn off for manual-only card creation.',
                    value: settings.privacy.aiProcessingConsent,
                  },
                  {
                    key: 'maskCalendarTitles',
                    title: 'Mask Course & Event Titles on Calendar Exports',
                    desc: 'Replace specific lecture names and locations with neutral study labels when exporting to Outlook, Google Calendar, or .ics.',
                    value: settings.privacy.maskCalendarTitles,
                  },
                  {
                    key: 'anonymousFeedback',
                    title: 'Anonymous Administrator Feedback',
                    desc: 'Automatically strip contact email and browser diagnostics when submitting feedback or bug reports.',
                    value: settings.privacy.anonymousFeedback,
                  },
                ] as const
              ).map((item) => (
                <label
                  key={item.key}
                  className="py-4 first:pt-1 last:pb-1 flex items-start justify-between gap-6 cursor-pointer"
                >
                  <div className="space-y-0.5">
                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      {item.title}
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed max-w-2xl">
                      {item.desc}
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={item.value}
                    onChange={(e) => {
                      updatePrivacy({ [item.key]: e.target.checked });
                      onNotify(`Updated privacy setting: ${item.title}`);
                    }}
                    className="mt-1 w-4 h-4 rounded border-slate-400 text-sky-600 focus:ring-sky-500 shrink-0"
                  />
                </label>
              ))}
            </div>
          </div>

          {/* Data Portability & Erasure */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Data Portability & Erasure
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Download a complete JSON archive of your lectures, quiz scores, and events, or permanently clear all stored records.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <a
                href="/api/download-source"
                download="lectura-source-code.zip"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Download Source (.zip)</span>
              </a>

              <button
                type="button"
                onClick={handleExportWorkspaceJson}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Export Data (JSON)</span>
              </button>

              {!confirmErase ? (
                <button
                  type="button"
                  onClick={() => setConfirmErase(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Erase All Data</span>
                </button>
              ) : (
                <div className="inline-flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await onEraseAllData();
                      setConfirmErase(false);
                      onNotify('All stored lectures, quizzes, events, and logs erased');
                    }}
                    className="px-3 py-2 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white"
                  >
                    Confirm Permanent Erase
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmErase(false)}
                    className="px-3 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* SECTION 3: DEDICATED FEEDBACK & BUG REPORTS TO SYSTEM ADMINISTRATORS */}
      {activeSection === 'feedback' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Feedback Form */}
          <form
            onSubmit={handleSendFeedback}
            className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] p-6 space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Send Feedback to System Administrators
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Logged to the administrator review queue or sent directly via{' '}
                  <span className="font-mono text-slate-700 dark:text-slate-300">{adminEmail}</span>
                  {' · '}
                  <span className="font-mono text-slate-700 dark:text-slate-300">{adminPhone}</span>{' '}
                  (WhatsApp &amp; Calls)
                </p>
              </div>
            </div>

            {feedbackError && (
              <div className="p-3 rounded-lg border border-rose-500/30 bg-rose-500/10 text-xs text-rose-600 dark:text-rose-300">
                {feedbackError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Report Category
                </label>
                <select
                  value={fbCategory}
                  onChange={(e) => setFbCategory(e.target.value as FeedbackCategory)}
                  className="w-full px-3 py-2 rounded-lg text-sm bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
                >
                  <option value="Bug Report">Bug Report</option>
                  <option value="Feature Request">Feature Request</option>
                  <option value="Calendar Sync">Calendar / Outlook Sync</option>
                  <option value="Privacy Inquiry">Privacy Inquiry</option>
                  <option value="Accessibility">Accessibility & Dark Mode</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Priority
                </label>
                <select
                  value={fbPriority}
                  onChange={(e) => setFbPriority(e.target.value as FeedbackPriority)}
                  className="w-full px-3 py-2 rounded-lg text-sm bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
                >
                  <option value="Low">Low</option>
                  <option value="Normal">Normal</option>
                  <option value="Urgent">Urgent</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Subject
              </label>
              <input
                type="text"
                required
                value={fbSubject}
                onChange={(e) => setFbSubject(e.target.value)}
                placeholder="e.g. Outlook reminder alarm offset or slide upload issue"
                className="w-full px-3 py-2 rounded-lg text-sm bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Detailed Feedback or Bug Steps
              </label>
              <textarea
                rows={4}
                required
                value={fbMessage}
                onChange={(e) => setFbMessage(e.target.value)}
                placeholder="Describe what happened, expected behavior, or suggestions for the system administrators..."
                className="w-full px-3 py-2 rounded-lg text-sm bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Reply Email {settings.privacy.anonymousFeedback ? '(Hidden by Privacy Mode)' : '(Optional)'}
                </label>
                <input
                  type="email"
                  disabled={settings.privacy.anonymousFeedback}
                  value={settings.privacy.anonymousFeedback ? '' : fbEmail}
                  onChange={(e) => setFbEmail(e.target.value)}
                  placeholder={
                    settings.privacy.anonymousFeedback ? 'Anonymous mode active' : 'you@university.edu'
                  }
                  className="w-full px-3 py-2 rounded-lg text-sm bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 disabled:opacity-50"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 pt-4 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={settings.privacy.anonymousFeedback}
                  checked={attachDiagnostics && !settings.privacy.anonymousFeedback}
                  onChange={(e) => setAttachDiagnostics(e.target.checked)}
                  className="rounded border-slate-400 text-sky-600"
                />
                <span>Attach theme & viewport context</span>
              </label>
            </div>

            <div className="pt-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-slate-200 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <a
                  href={mailtoHref}
                  className="inline-flex items-center gap-1.5 font-medium text-slate-600 dark:text-slate-300 hover:text-sky-500"
                >
                  <Mail className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Email Admin</span>
                </a>
                <span aria-hidden="true" className="text-slate-400">·</span>
                <a
                  href={whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 font-medium text-slate-600 dark:text-slate-300 hover:text-emerald-500"
                >
                  <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>WhatsApp ({adminPhone})</span>
                </a>
                <span aria-hidden="true" className="text-slate-400">·</span>
                <a
                  href={telHref}
                  className="inline-flex items-center gap-1.5 font-medium text-slate-600 dark:text-slate-300 hover:text-sky-500"
                >
                  <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Call</span>
                </a>
              </div>

              <button
                type="submit"
                disabled={isSendingFeedback}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white transition-colors whitespace-nowrap shrink-0"
              >
                <Send className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{isSendingFeedback ? 'Logging Feedback...' : 'Submit to Administrators'}</span>
              </button>
            </div>
          </form>

          {/* Admin Review Log */}
          <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Administrator Review Log
              </h3>
              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {feedback.length} logged
              </span>
            </div>

            {feedback.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                No feedback tickets submitted yet.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[460px] overflow-y-auto">
                {feedback.map((ticket) => (
                  <div key={ticket.id} className="p-4 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs font-mono">
                      <span className="text-sky-600 dark:text-sky-400 font-semibold">
                        {ticket.id} · {ticket.category}
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">{ticket.status}</span>
                    </div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {ticket.subject}
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      {ticket.message}
                    </p>
                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-500 pt-0.5">
                      {new Date(ticket.createdAt).toLocaleString()} ·{' '}
                      {ticket.anonymous ? 'Anonymous' : ticket.contactEmail || 'User'}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SECTION 4: ACTIVITY LOG, WRONG-ANSWER REPORTS & ADMIN STATS */}
      {activeSection === 'insights' && <AdminInsightsPanel onNotify={onNotify} />}
    </section>
  );
};
