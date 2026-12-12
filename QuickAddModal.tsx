import React from 'react';
import { Bell, Calendar, Layers, X } from 'lucide-react';
import type { TabId } from '../types';

interface QuickAddModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigate: (tab: TabId) => void;
}

export const QuickAddModal: React.FC<QuickAddModalProps> = ({ isOpen, onClose, onNavigate }) => {
  if (!isOpen) return null;

  const actions: Array<{
    title: string;
    description: string;
    tab: TabId;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      title: 'Add or Import Lecture Timetable',
      description: 'Add a weekly lecture manually or import your timetable from a picture, PDF, or schedule text.',
      tab: 'timetable',
      icon: Calendar,
    },
    {
      title: 'Upload Lecture Material for Short Quiz',
      description: 'Upload PDF slides, PowerPoint (.pptx), pictures, or lecture videos to generate short quiz cards.',
      tab: 'quizzes',
      icon: Layers,
    },
    {
      title: 'Create or Import Custom Events',
      description: 'Add events manually or import from text, picture, PDF, or PowerPoint synced with Calendar & Outlook.',
      tab: 'reminders',
      icon: Bell,
    },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-add-title"
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] p-6 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 id="quick-add-title" className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
            Quick Add
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Quick Add"
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-2.5">
          {actions.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.tab}
                type="button"
                onClick={() => {
                  onNavigate(item.tab);
                  onClose();
                }}
                className="w-full flex items-start gap-3.5 p-4 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-sky-500/60 hover:bg-slate-50 dark:hover:bg-[#192231] text-left transition-colors"
              >
                <div className="p-2 rounded-lg bg-sky-500/10 text-sky-600 dark:text-sky-400 shrink-0">
                  <Icon className="w-4 h-4" aria-hidden="true" />
                </div>
                <div className="space-y-1">
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {item.title}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {item.description}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
