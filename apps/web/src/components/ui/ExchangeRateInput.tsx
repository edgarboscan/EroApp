import React from 'react';

export interface ExchangeRateInputProps {
  value: number;
  onChange: (rate: number) => void;
  label?: string;
  id?: string;
  disabled?: boolean;
  step?: string;
  className?: string;
}

/**
 * Campo numérico estandarizado para la Tasa Oficial BCV.
 * Garantiza que `<input type="number">` reciba siempre un valor numérico válido
 * (sin comas de formato local que dejen el campo en blanco).
 */
export const ExchangeRateInput: React.FC<ExchangeRateInputProps> = ({
  value,
  onChange,
  label = 'Tasa Oficial BCV',
  id,
  disabled = false,
  step = '0.01',
  className = '',
}) => {
  const numericValue = Number.isFinite(value) && value > 0 ? value : '';

  return (
    <div>
      {label && (
        <label
          htmlFor={id}
          className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1"
        >
          {label}
        </label>
      )}
      <input
        id={id}
        type="number"
        step={step}
        min="0"
        disabled={disabled}
        value={numericValue}
        onChange={(e) => onChange(Number(e.target.value))}
        className={`w-full text-xs bg-white dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-700 rounded-lg px-3 py-2 text-neutral-800 dark:text-neutral-200 text-right font-mono focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 disabled:opacity-50 ${className}`}
      />
    </div>
  );
};
