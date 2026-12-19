import { useEffect, useState } from 'react';
import { useExchangeRateStore } from '../stores/exchangeRateStore';

/**
 * Mantiene sincronizada la tasa oficial BCV del store global con el estado local
 * de cualquier formulario, evitando quedarse con valores de respaldo antiguos.
 */
export function useSyncedExchangeRate(
  options: { pauseSync?: boolean; fallback?: number } = {},
) {
  const globalRate = useExchangeRateStore((s) => s.rate);
  const fetchRate = useExchangeRateStore((s) => s.fetchRate);
  const fallback = options.fallback ?? 1;
  const [exchangeRate, setExchangeRate] = useState<number>(
    globalRate > 0 ? globalRate : fallback,
  );

  useEffect(() => {
    if (globalRate <= 0) {
      fetchRate().catch(() => {});
    }
  }, [globalRate, fetchRate]);

  useEffect(() => {
    if (!options.pauseSync && globalRate > 0) {
      setExchangeRate(globalRate);
    }
  }, [globalRate, options.pauseSync]);

  return {
    exchangeRate,
    setExchangeRate,
    globalRate,
    resetToOfficialRate: () => {
      if (globalRate > 0) setExchangeRate(globalRate);
    },
  };
}
