import React from 'react'
import { Check, X } from 'lucide-react'

export interface StepItem {
  id: string | number
  label: string
  description?: string
  status: 'completed' | 'current' | 'upcoming' | 'error' | 'success'
}

export function Stepper({
  steps,
  compact = false,
  tone = 'blue',
}: {
  steps: StepItem[]
  compact?: boolean
  tone?: 'blue' | 'brand'
}) {
  const circleSize = compact ? 'w-8 h-8' : 'w-8 h-8 sm:w-10 sm:h-10'
  const iconSize = compact ? 'w-4 h-4' : 'w-4 h-4 sm:w-5 sm:h-5'
  const titleSize = compact ? 'text-xs' : 'text-[11px] sm:text-sm'
  const descSize = compact ? 'text-[10px]' : 'text-xs'
  const labelMinHeight = compact ? 'min-h-9' : 'min-h-11 sm:min-h-12'
  const isBrand = tone === 'brand'
  const activeIndex = (() => {
    let index = -1
    steps.forEach((step, stepIndex) => {
      if (
        step.status === 'completed' ||
        step.status === 'success' ||
        step.status === 'current' ||
        step.status === 'error'
      ) {
        index = stepIndex
      }
    })
    return index
  })()
  const trackInset = steps.length > 1 ? `${50 / steps.length}%` : '0%'

  return (
    <div className="w-full">
      <div
        className="relative grid w-full"
        style={{
          gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))`,
        }}
      >
        {steps.length > 1 && (
          <div
            className="pointer-events-none absolute top-4 grid h-0.5 sm:top-5"
            style={{
              left: trackInset,
              right: trackInset,
              gridTemplateColumns: `repeat(${steps.length - 1}, minmax(0, 1fr))`,
            }}
          >
            {steps.slice(0, -1).map((step, segIndex) => {
              const nextStep = steps[segIndex + 1]
              const segDone =
                step.status === 'completed' || step.status === 'success'
              const segColor = isBrand
                ? nextStep?.status === 'error'
                  ? 'bg-rose-400'
                  : segDone && nextStep?.status !== 'upcoming'
                    ? 'bg-emerald-500'
                    : 'bg-slate-200'
                : segIndex < activeIndex
                  ? 'bg-[#1152D4]'
                  : 'bg-slate-200'
              return (
                <div
                  key={`${step.id}-seg`}
                  className={`h-full transition-colors duration-500 ${segColor}`}
                />
              )
            })}
          </div>
        )}
        {steps.map((step, index) => {
          const isCompleted = step.status === 'completed'
          const isSuccess = step.status === 'success'
          const isCurrent = step.status === 'current'
          const isError = step.status === 'error'

          return (
            <div
              key={step.id}
              className="relative z-10 flex min-w-0 flex-col items-center text-center"
            >
              <div className="flex w-full items-center justify-center">
                <div
                  className={`shrink-0 ${circleSize} rounded-full flex items-center justify-center font-semibold ${titleSize} transition-all duration-300
                    ${isCompleted && !isError && !isSuccess ? (isBrand ? 'bg-emerald-600 text-white shadow-sm shadow-emerald-600/25' : 'bg-[#1152D4] text-white shadow-md shadow-[#1152D4]/30') : ''}
                    ${isSuccess ? (isBrand ? 'bg-emerald-600 text-white shadow-sm shadow-emerald-600/25' : 'bg-green-500 text-white shadow-md shadow-green-500/30') : ''}
                    ${isCurrent ? (isBrand ? 'bg-[#a1001f] text-white ring-4 ring-[#a1001f]/15' : 'bg-[#1152D4] text-white shadow-md ring-4 ring-[#1152D4]/20') : ''}
                    ${isError ? 'bg-rose-600 text-white shadow-sm shadow-rose-600/25' : ''}
                    ${!isCompleted && !isCurrent && !isError && !isSuccess ? (isBrand ? 'bg-white text-slate-500 border border-slate-300' : 'bg-slate-100 text-slate-400 border-2 border-slate-200') : ''}
                  `}
                >
                  {(isCompleted || isSuccess) && !isError ? (
                    <Check className={iconSize} />
                  ) : isError ? (
                    <X className={iconSize} />
                  ) : (
                    index + 1
                  )}
                </div>
              </div>
              <div
                className={`${compact ? 'mt-1.5 w-full' : 'mt-2 w-full sm:mt-3'} ${labelMinHeight} px-1 text-center`}
              >
                <p
                  className={`${titleSize} wrap-break-word leading-tight font-semibold whitespace-normal transition-colors ${
                    (isCompleted || isSuccess) && !isError
                      ? 'text-slate-900'
                      : isCurrent
                        ? isBrand ? 'text-[#a1001f]' : 'text-[#1152D4]'
                        : isError
                          ? 'text-red-500'
                          : 'text-slate-400'
                  }`}
                >
                  {step.label}
                </p>
                {step.description && (
                  <p
                    className={`${descSize} mt-0.5 whitespace-pre-line ${
                      isCurrent ? 'text-slate-600' : 'text-slate-400'
                    }`}
                  >
                    {step.description}
                  </p>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
