import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Search, ChevronDown, X } from 'lucide-react';

export interface IngredientOption {
  id: string;
  sku: string;
  name: string;
  unitOfMeasure: string;
}

interface IngredientSearchSelectProps {
  options: IngredientOption[];
  value: string;
  onChange: (productId: string) => void;
  placeholder?: string;
  allowEmpty?: boolean;
  emptyLabel?: string;
}

export const IngredientSearchSelect: React.FC<IngredientSearchSelectProps> = ({
  options,
  value,
  onChange,
  placeholder = 'Buscar ingrediente por nombre o SKU...',
  allowEmpty = false,
  emptyLabel = 'No descuenta inventario',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [isOpen]);

  const selectedOption = useMemo(
    () => options.find((o) => o.id === value) || null,
    [options, value]
  );

  const filteredOptions = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return options.slice(0, 60);
    return options
      .filter(
        (o) =>
          o.name.toLowerCase().includes(q) ||
          o.sku.toLowerCase().includes(q)
      )
      .slice(0, 60);
  }, [options, searchTerm]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-left text-neutral-900 dark:text-neutral-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
      >
        <span className="truncate">
          {selectedOption
            ? `${selectedOption.sku} - ${selectedOption.name} (${selectedOption.unitOfMeasure})`
            : allowEmpty
              ? emptyLabel
              : 'Seleccionar ingrediente...'}
        </span>
        <div className="flex items-center gap-1 shrink-0">
          {allowEmpty && value && (
            <span
              role="button"
              tabIndex={0}
              onClick={(e) => {
                e.stopPropagation();
                onChange('');
                setSearchTerm('');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.stopPropagation();
                  onChange('');
                  setSearchTerm('');
                }
              }}
              className="p-0.5 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200"
              title="Limpiar selección"
            >
              <X className="w-3.5 h-3.5" />
            </span>
          )}
          <ChevronDown className="w-4 h-4 text-neutral-400" />
        </div>
      </button>

      {isOpen && (
        <div className="absolute z-50 mt-1 w-full bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg shadow-lg overflow-hidden">
          <div className="p-2 border-b border-neutral-200 dark:border-neutral-800 flex items-center gap-2 bg-neutral-50 dark:bg-neutral-950">
            <Search className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
            <input
              ref={inputRef}
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={placeholder}
              className="w-full bg-transparent text-xs text-neutral-900 dark:text-neutral-100 focus:outline-none"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="text-neutral-400 hover:text-neutral-600"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="max-h-56 overflow-y-auto divide-y divide-neutral-100 dark:divide-neutral-800">
            {allowEmpty && (
              <button
                type="button"
                onClick={() => {
                  onChange('');
                  setIsOpen(false);
                  setSearchTerm('');
                }}
                className={`w-full text-left px-3 py-2 text-xs hover:bg-sky-50 dark:hover:bg-sky-950/40 ${
                  !value ? 'bg-sky-50 dark:bg-sky-950/30 font-semibold text-sky-700 dark:text-sky-300' : 'text-neutral-500'
                }`}
              >
                {emptyLabel}
              </button>
            )}

            {filteredOptions.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-neutral-400">
                No se encontraron ingredientes con "{searchTerm}"
              </div>
            ) : (
              filteredOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    onChange(opt.id);
                    setIsOpen(false);
                    setSearchTerm('');
                  }}
                  className={`w-full text-left px-3 py-2 text-xs hover:bg-sky-50 dark:hover:bg-sky-950/40 flex items-center justify-between gap-2 ${
                    opt.id === value
                      ? 'bg-sky-50 dark:bg-sky-950/40 font-semibold text-sky-700 dark:text-sky-300'
                      : 'text-neutral-800 dark:text-neutral-200'
                  }`}
                >
                  <span className="truncate">
                    <span className="font-mono text-[11px] text-neutral-500 mr-1.5">{opt.sku}</span>
                    {opt.name}
                  </span>
                  <span className="text-[11px] font-mono text-neutral-500 shrink-0">
                    {opt.unitOfMeasure}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
