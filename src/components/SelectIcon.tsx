import { Icon } from './ui';

// Select: one checkbox with a large tick running out of it, as the cases
// are ticked while selecting. One box rather than a list of them, which at
// the header's icon size ran together; the size and strokes of the other
// icon buttons (Icon).
export function SelectIcon({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <path d="M21 10.5V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h12.5" />
      <path d="m9 11 3 3L22 4" />
    </Icon>
  );
}
