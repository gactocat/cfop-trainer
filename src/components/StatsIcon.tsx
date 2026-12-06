import { Icon } from './ui';

/** Bars rising: the Stats page (the top page's Solve panel, a records page's header). */
export const StatsIcon = ({ className }: { className?: string }) => (
  <Icon className={className}><path d="M4 20h16" /><path d="M7 16v-5" /><path d="M12 16V6" /><path d="M17 16v-8" /></Icon>
);
