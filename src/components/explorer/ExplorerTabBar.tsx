import React from 'react';
import { X, Plus, Layers } from 'lucide-react';
import { MacFolderIcon } from '../common/MacIcons';

export interface TabData {
  id: string;
  title: string;
  path: string;
  viewMode?: 'grid' | 'table' | 'columns' | 'gallery';
}

interface ExplorerTabBarProps {
  tabs: TabData[];
  activeTabId: string;
  onSelectTab: (tabId: string) => void;
  onCloseTab: (tabId: string) => void;
  onNewTab: () => void;
}

export const ExplorerTabBar: React.FC<ExplorerTabBarProps> = ({
  tabs,
  activeTabId,
  onSelectTab,
  onCloseTab,
  onNewTab
}) => {
  return (
    <div className="flex items-center px-3 pt-2.5 pb-0.5 select-none overflow-x-auto no-scrollbar gap-2 flex-shrink-0">
      <div className="flex items-center gap-1.5 px-2 py-1 rounded-xl afm-capsule max-w-full overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-1.5 px-2 text-[10px] font-bold uppercase tracking-widest text-[var(--mac-text-muted)] border-r border-[var(--mac-border)] pr-2.5 mr-0.5">
          <Layers className="w-3 h-3 text-[var(--mac-accent)]" />
          <span className="hidden sm:inline">Spaces</span>
        </div>

        {tabs.map(tab => {
          const isActive = tab.id === activeTabId;
          const displayTitle =
            tab.title || (tab.path ? tab.path.split(/[\\/]/).filter(Boolean).pop() || tab.path : 'Home');

          return (
            <div
              key={tab.id}
              onClick={() => onSelectTab(tab.id)}
              className={`group relative flex items-center gap-2 px-3 py-1 rounded-lg text-xs cursor-pointer transition-all max-w-[200px] min-w-[110px] ${
                isActive
                  ? 'bg-[var(--mac-accent)]/15 text-[var(--mac-text-primary)] font-semibold border border-[var(--mac-accent)]/40 shadow-xs'
                  : 'text-[var(--mac-text-secondary)] hover:bg-black/5 dark:hover:bg-white/5 hover:text-[var(--mac-text-primary)] border border-transparent'
              }`}
              title={tab.path || 'Studio Home'}
            >
              {isActive && (
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--mac-accent)] shadow-[0_0_8px_var(--mac-accent)] flex-shrink-0" />
              )}
              <MacFolderIcon size={14} className="flex-shrink-0" />
              <span className="truncate flex-1 text-[11.5px]">{displayTitle}</span>

              {tabs.length > 1 && (
                <button
                  onClick={e => {
                    e.stopPropagation();
                    onCloseTab(tab.id);
                  }}
                  className="p-0.5 rounded-full hover:bg-black/10 dark:hover:bg-white/15 opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0"
                  title="Close Space (Ctrl+W)"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          );
        })}

        <button
          onClick={onNewTab}
          className="flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-[var(--mac-text-muted)] hover:text-[var(--mac-accent)] transition-colors text-[11px] font-medium flex-shrink-0"
          title="New Space (Ctrl+T)"
        >
          <Plus className="w-3.5 h-3.5" />
          <span className="hidden md:inline">New</span>
        </button>
      </div>
    </div>
  );
};
