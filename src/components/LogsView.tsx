import React, {useMemo, useState} from 'react';
import {Search} from 'lucide-react';
import {formatDateTimeMdW} from '../utils/memberUtils';
import type {ActivityLog} from '../types/atelier';

interface LogsViewProps {
  logs: ActivityLog[];
}

export const LogsView: React.FC<LogsViewProps> = ({logs}) => {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('すべて');

  const categories = useMemo(() => {
    const set = new Set<string>(['すべて']);
    logs.forEach((l) => {
      if (l.category) set.add(l.category);
    });
    return Array.from(set);
  }, [logs]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return logs.filter((l) => {
      if (category !== 'すべて' && l.category !== category) return false;
      if (!q) return true;
      return (
        l.actor.toLowerCase().includes(q) ||
        l.action.toLowerCase().includes(q) ||
        l.detail.toLowerCase().includes(q) ||
        l.category.toLowerCase().includes(q)
      );
    });
  }, [logs, query, category]);

  return (
    <div className="space-y-3">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-[#3A2930] dark:text-[#F7EDF0]">
          操作変更履歴ログ
        </h1>
        <p className="mt-0.5 text-xs text-[#6E5660] dark:text-[#CBB6BE]">
          名簿更新・予約・チケット発行・Googleドライブ保存・自動連携の履歴を確認できます
        </p>
      </div>

      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#8C727D] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="操作者・内容で絞り込み..."
            className="w-full min-h-[38px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#261D21] pl-9 pr-3 text-sm"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`min-h-[34px] rounded px-2.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                category === cat
                  ? 'bg-[#D45D79] dark:bg-[#C85A75] text-white'
                  : 'border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#261D21] text-[#6E5660] dark:text-[#CBB6BE]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#261D21] overflow-hidden">
        {filtered.length === 0 ? (
          <p className="p-6 text-center text-xs text-[#8C727D] dark:text-[#A48E96]">
            履歴ログはまだ記録されていません
          </p>
        ) : (
          <div className="divide-y divide-[#F7E5EC] dark:divide-[#382B31]">
            {filtered.map((log, i) => (
              <div
                key={`${log.timestamp}-${i}`}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 px-3.5 py-2.5 text-sm"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-1.5 text-xs text-[#8C727D] dark:text-[#A48E96]">
                    <span className="font-mono-num">{formatDateTimeMdW(log.timestamp)}</span>
                    <span>·</span>
                    <span>{log.category || '一般'}</span>
                    <span>·</span>
                    <span>{log.actor}</span>
                  </div>
                  <div className="mt-0.5 text-xs sm:text-sm font-medium text-[#3A2930] dark:text-[#F7EDF0] break-words">
                    {log.action}
                    {log.detail ? (
                      <span className="ml-1.5 font-normal text-[#6E5660] dark:text-[#CBB6BE]">
                        — {log.detail}
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
