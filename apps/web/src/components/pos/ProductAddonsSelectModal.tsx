import React, { useState, useEffect } from 'react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { Check, Plus, Minus } from 'lucide-react';
import type { SelectedAddonItem } from '@ero/shared';

export interface AssignableAddonOption {
  addonId: string;
  name: string;
  description?: string | null;
  priceUsd: number;
  currency?: 'USD' | 'VES';
  isRequired?: boolean;
  maxQuantity?: number;
}

interface ProductAddonsSelectModalProps {
  isOpen: boolean;
  onClose: () => void;
  productName: string;
  basePriceUsd: number;
  addons: AssignableAddonOption[];
  initialSelected?: SelectedAddonItem[];
  onConfirm: (selected: SelectedAddonItem[]) => void;
}

export const ProductAddonsSelectModal: React.FC<ProductAddonsSelectModalProps> = ({
  isOpen,
  onClose,
  productName,
  basePriceUsd,
  addons,
  initialSelected = [],
  onConfirm,
}) => {
  const [selectedMap, setSelectedMap] = useState<Record<string, number>>({});

  useEffect(() => {
    if (!isOpen) return;
    const init: Record<string, number> = {};
    for (const s of initialSelected) {
      init[s.addonId] = s.quantity || 1;
    }
    for (const a of addons) {
      if (a.isRequired && !init[a.addonId]) {
        init[a.addonId] = 1;
      }
    }
    setSelectedMap(init);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, productName]);

  const toggleAddon = (addon: AssignableAddonOption) => {
    setSelectedMap((prev) => {
      const next = { ...prev };
      if (next[addon.addonId]) {
        delete next[addon.addonId];
      } else {
        next[addon.addonId] = 1;
      }
      return next;
    });
  };

  const changeQty = (addon: AssignableAddonOption, delta: number) => {
    const maxQ = addon.maxQuantity || 1;
    setSelectedMap((prev) => {
      const current = prev[addon.addonId] || 0;
      const updated = Math.max(0, Math.min(maxQ, current + delta));
      const next = { ...prev };
      if (updated === 0) {
        delete next[addon.addonId];
      } else {
        next[addon.addonId] = updated;
      }
      return next;
    });
  };

  const selectedItems: SelectedAddonItem[] = addons
    .filter((a) => (selectedMap[a.addonId] || 0) > 0)
    .map((a) => ({
      addonId: a.addonId,
      name: a.name,
      priceUsd: Number(a.priceUsd || 0),
      quantity: selectedMap[a.addonId] || 1,
    }));

  const addonsTotalUsd = selectedItems.reduce(
    (sum, item) => sum + item.priceUsd * item.quantity,
    0
  );

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Adicionales: ${productName}`}
      maxWidth="max-w-lg"
    >
      <div className="flex flex-col gap-4">
        <div className="p-3 bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-lg flex items-center justify-between text-xs">
          <span className="text-neutral-600 dark:text-neutral-400">Precio base del producto:</span>
          <span className="font-mono font-bold text-neutral-900 dark:text-neutral-100">
            ${basePriceUsd.toFixed(2)}
          </span>
        </div>

        <div className="border border-neutral-200 dark:border-neutral-800 rounded-lg divide-y divide-neutral-200 dark:divide-neutral-800 max-h-72 overflow-y-auto">
          {addons.map((addon) => {
            const qty = selectedMap[addon.addonId] || 0;
            const isSelected = qty > 0;
            const maxQ = addon.maxQuantity || 1;
            return (
              <div
                key={addon.addonId}
                className={`flex items-center justify-between gap-3 p-3 text-xs transition-colors ${
                  isSelected ? 'bg-sky-50/70 dark:bg-sky-950/30' : 'hover:bg-neutral-50 dark:hover:bg-neutral-900/40'
                }`}
              >
                <button
                  type="button"
                  onClick={() => toggleAddon(addon)}
                  className="flex items-center gap-2.5 text-left flex-1 cursor-pointer"
                >
                  <div
                    className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                      isSelected
                        ? 'bg-sky-600 border-sky-600 text-white'
                        : 'border-neutral-300 dark:border-neutral-600'
                    }`}
                  >
                    {isSelected && <Check className="w-3 h-3" />}
                  </div>
                  <div>
                    <div className="font-semibold text-neutral-900 dark:text-neutral-100 flex items-center gap-1.5">
                      <span>{addon.name}</span>
                      {addon.isRequired && <Badge variant="warning">Requerido</Badge>}
                    </div>
                    {addon.description && (
                      <div className="text-[11px] text-neutral-500">{addon.description}</div>
                    )}
                  </div>
                </button>

                <div className="flex items-center gap-3 shrink-0">
                  <span className="font-mono font-semibold text-neutral-700 dark:text-neutral-200">
                    {addon.priceUsd > 0 ? `+$${addon.priceUsd.toFixed(2)}` : 'Sin costo'}
                  </span>

                  {isSelected && maxQ > 1 && (
                    <div className="flex items-center gap-1 border border-neutral-300 dark:border-neutral-700 rounded-lg px-1 py-0.5 bg-white dark:bg-neutral-900">
                      <button
                        type="button"
                        onClick={() => changeQty(addon, -1)}
                        className="p-0.5 hover:text-rose-600"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="px-1.5 font-mono font-semibold">{qty}</span>
                      <button
                        type="button"
                        onClick={() => changeQty(addon, 1)}
                        className="p-0.5 hover:text-sky-600"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div className="p-3 bg-neutral-100 dark:bg-neutral-900 rounded-lg flex items-center justify-between text-xs">
          <div>
            <span className="text-neutral-500">Adicionales seleccionados: </span>
            <strong className="font-mono">+${addonsTotalUsd.toFixed(2)}</strong>
          </div>
          <div>
            <span className="text-neutral-500">Total unitario: </span>
            <strong className="font-mono text-sm text-sky-700 dark:text-sky-400">
              ${(basePriceUsd + addonsTotalUsd).toFixed(2)}
            </strong>
          </div>
        </div>

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onClose} className="rounded-lg">
            Cancelar
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => {
              onConfirm(selectedItems);
              onClose();
            }}
            className="rounded-lg"
          >
            Agregar al Pedido
          </Button>
        </div>
      </div>
    </Modal>
  );
};
