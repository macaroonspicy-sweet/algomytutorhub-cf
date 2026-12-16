import React, { useState } from 'react';
import { Star } from 'lucide-react';
import { Input } from '@/components/ui/input';

export default function StarPointInput({ value = 0, onChange }) {
  const [draft, setDraft] = useState('');
  const [isEditing, setIsEditing] = useState(false);

  const numericValue = Math.min(Math.max(Number(value) || 0, 0), 5);

  const handleStarClick = (starNum) => {
    setIsEditing(false);
    setDraft(String(starNum));
    onChange?.(starNum);
  };

  const handleFocus = () => {
    setIsEditing(true);
    setDraft(numericValue > 0 ? String(numericValue) : '');
  };

  const handleBlur = () => {
    setIsEditing(false);
  };

  const handleInputChange = (e) => {
    const raw = e.target.value.replace(',', '.');
    setDraft(raw);

    if (raw.trim() === '') {
      onChange?.(0);
      return;
    }

    const parsed = parseFloat(raw);
    if (!Number.isNaN(parsed)) {
      const clamped = Math.min(Math.max(parsed, 0), 5);
      onChange?.(clamped);
    }
  };

  const displayedInput = isEditing ? draft : numericValue > 0 ? String(numericValue) : '';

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
              <div
                className="absolute inset-0 overflow-hidden pointer-events-none"
                style={{ width: `${fill * 100}%` }}
              >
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
        value={displayedInput}
        onFocus={handleFocus}
        onBlur={handleBlur}
        onChange={handleInputChange}
        placeholder="e.g. 3.8, 4, 4.3"
        className="bg-muted border-border w-40"
      />
    </div>
  );
}