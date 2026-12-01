import React from 'react';
import { initials } from '../../lib/format';

// Casino chip colours, each with the ink its initials read in at 4.5:1 or
// better. Each player gets a stable chip based on their id.
export const CHIPS = [
  { chip: '#ED7B3F', ink: '#141414' },
  { chip: '#3B6FD4', ink: '#ffffff' },
  { chip: '#2B8358', ink: '#ffffff' },
  { chip: '#C9433F', ink: '#ffffff' },
  { chip: '#7B55C7', ink: '#ffffff' },
  { chip: '#D9A21B', ink: '#141414' },
  { chip: '#727377', ink: '#ffffff' },
  { chip: '#1F9AA8', ink: '#141414' },
];

function chipFor(id = '') {
  let h = 0;
  for (let i = 0; i < id.length; i += 1) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return CHIPS[h % CHIPS.length];
}

export function chipColor(id = '') {
  return chipFor(id).chip;
}

/** A player avatar drawn as a poker chip with their initials. */
export default function Avatar({ profile, id, size = 40 }) {
  const { chip, ink } = chipFor(id || profile?.id || '');
  return (
    <span
      className="avatar"
      style={{ '--chip': chip, '--chip-ink': ink, '--size': `${size}px` }}
      aria-hidden="true"
    >
      <span className="avatar-face">{initials(profile)}</span>
    </span>
  );
}
