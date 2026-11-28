import { Moon, Sun } from 'lucide-react';

export type AppTab = 'home' | 'guide' | 'learn' | 'check';

interface TopNavProps {
  activeTab: AppTab;
  onNavigate: (tab: AppTab) => void;
  isDarkMode: boolean;
  onToggleDarkMode: () => void;
}

export function TopNav({
  activeTab,
  onNavigate,
  isDarkMode,
  onToggleDarkMode,
}: TopNavProps) {
  const tabs: Array<{ id: AppTab; label: string }> = [
    { id: 'home', label: 'Home' },
    { id: 'guide', label: 'Guide' },
    { id: 'learn', label: 'Learn' },
    { id: 'check', label: 'Check' },
  ];

  return (
    <header
      className="sticky top-0 z-30 border-b no-print"
      style={{
        backgroundColor: 'var(--header-bg)',
        borderColor: 'var(--header-border)',
      }}
    >
      <div
        className="mx-auto px-6 h-16 flex items-center justify-between gap-6"
        style={{ maxWidth: 'var(--page-max-width)' }}
      >
        {/* Zone 1: Brand wordmark */}
        <button
          type="button"
          onClick={() => onNavigate('home')}
          className="inline-flex items-center gap-3 whitespace-nowrap shrink-0 cursor-pointer rounded-[6px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--accent)]"
        >
          <svg
            width="28"
            height="28"
            viewBox="0 0 32 32"
            fill="none"
            aria-hidden="true"
          >
            <rect width="32" height="32" rx="8" fill="var(--accent)" />
            <path d="M12 9.5L22.5 16L12 22.5V9.5Z" fill="#FFFFFF" />
          </svg>
          <span
            className="text-[18px] font-bold tracking-tight"
            style={{ color: 'var(--header-text)' }}
          >
            Show Once
          </span>
        </button>

        {/* Zone 2: Primary navigation tabs */}
        <nav className="flex items-center gap-5 sm:gap-6" aria-label="Primary navigation">
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                title={tab.label}
                onClick={() => onNavigate(tab.id)}
                className="relative min-h-[44px] px-2 text-[16px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--accent)] rounded-[6px]"
                style={{
                  color: isActive ? 'var(--accent)' : 'var(--header-text)',
                }}
              >
                {tab.label}
                {isActive && (
                  <span
                    className="absolute inset-x-1 -bottom-[1px] h-[2px]"
                    style={{ backgroundColor: 'var(--accent)' }}
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Theme Toggle */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onToggleDarkMode}
            title={isDarkMode ? 'Switch to light theme' : 'Switch to dark theme'}
            aria-label={isDarkMode ? 'Switch to light theme' : 'Switch to dark theme'}
            className="p-2.5 rounded-[6px] border cursor-pointer transition-colors"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
              color: 'var(--text)',
            }}
          >
            {isDarkMode ? (
              <Sun className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Moon className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
