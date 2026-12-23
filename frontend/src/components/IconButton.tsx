import type { ComponentPropsWithoutRef } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '../lib/utils';

type IconButtonProps = Omit<ComponentPropsWithoutRef<'button'>, 'children' | 'aria-label'> & {
  icon: LucideIcon;
  label: string;
};

export function IconButton({ icon: Icon, label, title = label, className, ...props }: IconButtonProps) {
  return (
    <button type="button" className={cn('nx-icon', className)} aria-label={label} title={title} {...props}>
      <Icon size={16} aria-hidden="true" />
    </button>
  );
}
