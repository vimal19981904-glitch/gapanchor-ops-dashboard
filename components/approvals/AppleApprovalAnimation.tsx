'use client';

import React from 'react';

export type ApprovalAnimStage = 'idle' | 'ring' | 'check' | 'exiting';

interface AppleApprovalAnimationProps {
  stage: ApprovalAnimStage;
  size?: number;
}

/**
 * Single-ring black Face ID–style circular confirmation animation.
 * Draws a single #171717 circle and a progressive black (#171717) SVG checkmark.
 */
export default function AppleApprovalAnimation({
  stage,
  size = 28,
}: AppleApprovalAnimationProps) {
  if (stage === 'idle') return null;

  const isCheck = stage === 'check' || stage === 'exiting';

  return (
    <div
      className={`inline-flex items-center justify-center transition-transform duration-300 ease-out motion-reduce:transition-none ${
        isCheck ? 'scale-105' : 'scale-100'
      }`}
      aria-live="polite"
      aria-label={isCheck ? 'Approved' : 'Processing'}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`overflow-visible text-[#171717] dark:text-slate-100 ${
          isCheck ? '' : 'animate-[spin_0.85s_linear_infinite] motion-reduce:animate-none'
        }`}
      >
        {/* Single circle only — rotates via SVG wrapper while processing, closes cleanly on check */}
        <circle
          cx="16"
          cy="16"
          r="13"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeDasharray="81.68"
          strokeDashoffset={isCheck ? '0' : '22'}
          transform="rotate(-90 16 16)"
          className="transition-[stroke-dashoffset] duration-250 ease-out motion-reduce:transition-none"
        />

        {/* Progressive checkmark */}
        <path
          d="M10.5 16.5L14.3 20.3L21.8 12"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray="20"
          strokeDashoffset={isCheck ? '0' : '20'}
          className="transition-[stroke-dashoffset] duration-300 delay-75 ease-out motion-reduce:transition-none"
        />
      </svg>
    </div>
  );
}
