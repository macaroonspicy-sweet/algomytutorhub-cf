import React, { useState, useEffect } from 'react';
import { Star } from 'lucide-react';
import { Input } from '@/components/ui/input';

export default function StarPointInput({ value = 0, onChange }) {
  const [draft, setDraft] = useState(value > 0 ? String(value) : '');

  useEffect(() => {
    if (!value || Number(value) === 0) {
      setDraft('');
    } else if (parseFloat(draft) !== Number(value)) {
      setDraft(String(value));
    }
  }, [value]);

  const handleStarClick = (starNum) => {
    setDraft(String(starNum));
    onChange(starNum);
  };

  const handleInputChange = (e) => {
    const raw = e.target.value;
    setDraft(raw);

    if (raw.trim() === '') {
      onChange(0);
      return;
    }

    const parsed = parseFloat(raw);
    if (!Number.isNaN(parsed) && parsed >= 0 && parsed <= 5) {
      onChange(parsed);
    }
  };

  const numericValue = Number(value) || 0;

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1 relative">
        {[1, 2, 3, 4, 5].map((s) => {
          const fill = Math.min(Math.max(numericValue - (s - 1), 0), 1);
          return (
            <button
              key={s}
              type="button"
              onClick={() => handleStarClick(s)}
              className="relative w-7 h-7 cursor-pointer focus:outline-none transition-transform hover:scale-110"
              title={`Rate ${s}/5`}
            >
              <Star className="w-7 h-7 text-border absolute inset-0" />
              <div className="absolute inset-0 overflow-hidden pointer-events-none" style={{ width: `${fill * 100}%` }}>
                <Star className="w-7 h-7 fill-yellow-400 text-yellow-400" />
              </div>
            </button>
          );
        })}
        <span className="ml-2 text-sm font-semibold text-yellow-400">{numericValue}/5</span>
      </div>
      <Input
        type="number"
        min="0"
        max="5"
        step="0.1"
        value={draft}
        onChange={handleInputChange}
        placeholder="e.g. 3.8, 4, 4.3"
        className="bg-muted border-border w-40"
      />
    </div>
  );
}