import React from 'react';

/**
 * Segmented control (radio group styled as tabs).
 * size: 'sm' for compact filters, 'block' for a full-width form control.
 */
export default function Segmented({ options, value, onChange, label, size, labelledBy, describedBy, invalid }) {
  const sizeClass = size === 'sm' ? 'segmented-sm' : size === 'block' ? 'segmented-block' : '';
  return (
    <div
      className={`segmented ${sizeClass}`}
      role="radiogroup"
      aria-label={labelledBy ? undefined : label}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      aria-invalid={invalid || undefined}
    >
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={value === o.id}
          className={value === o.id ? 'is-active' : ''}
          onClick={() => onChange(o.id)}
        >
          {o.label}
          {o.badge ? <span className="seg-badge">{o.badge}</span> : null}
        </button>
      ))}
    </div>
  );
}
