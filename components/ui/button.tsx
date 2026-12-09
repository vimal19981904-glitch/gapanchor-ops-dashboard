import * as React from 'react';
import { cn } from '@/lib/utils';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'default' | 'outline' | 'ghost' | 'secondary' | 'destructive';
  size?: 'default' | 'sm' | 'icon';
}

const variantStyles: Record<NonNullable<ButtonProps['variant']>, string> = {
  default: 'bg-indigo-600 text-white hover:bg-indigo-700 shadow-sm',
  outline:
    'border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-[#111827] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800',
  ghost:
    'text-[#4B5563] dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-[#111827] dark:hover:text-white',
  secondary:
    'bg-slate-100 dark:bg-slate-800 text-[#111827] dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700',
  destructive:
    'bg-rose-600 text-white hover:bg-rose-700 shadow-sm',
};

const sizeStyles: Record<NonNullable<ButtonProps['size']>, string> = {
  default: 'h-10 px-4 py-2 text-sm',
  sm: 'h-8 px-3 text-xs',
  icon: 'h-9 w-9 p-0',
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'default', size = 'default', type = 'button', ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      className={cn(
        'inline-flex items-center justify-center gap-1.5 rounded-xl font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:pointer-events-none disabled:opacity-50 cursor-pointer',
        variantStyles[variant],
        sizeStyles[size],
        className
      )}
      {...props}
    />
  )
);
Button.displayName = 'Button';
