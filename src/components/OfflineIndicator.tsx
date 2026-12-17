import React from 'react';
import {WifiOff} from 'lucide-react';
import {useOnlineStatus} from '../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-16 md:bottom-4 left-3 z-50 flex items-center gap-1.5 rounded border border-[#D9A760] bg-[#FEF6E8] dark:bg-[#332919] px-3 py-1.5 text-xs font-medium text-[#7A5114] dark:text-[#F0C887]">
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>オフライン表示中 — オンライン復帰後に同期できます</span>
    </div>
  );
};
