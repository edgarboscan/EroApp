import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Search, ChevronDown, X } from 'lucide-react';

export interface ParsedSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
  group?: string;
}

function extractNodeText(node: React.ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractNodeText).join('');
  if (React.isValidElement(node)) {
    const props = node.props as { children?: React.ReactNode };
    return extractNodeText(props.children);
  }
  return '';
}

function parseOptionsFromChildren(
  children: React.ReactNode,
  groupName?: string
): ParsedSelectOption[] {
  const result: ParsedSelectOption[] = [];
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement(child)) return;
    if (child.type === React.Fragment) {
      const fragProps = child.props as { children?: React.ReactNode };
      result.push(...parseOptionsFromChildren(fragProps.children, groupName));
      return;
    }
    if (child.type === 'optgroup') {
      const grpProps = child.props as { label?: string; children?: React.ReactNode };
      result.push(...parseOptionsFromChildren(grpProps.children, grpProps.label));
      return;
    }
    if (child.type === 'option') {
      const optProps = child.props as {
        value?: string | number | readonly string[];
        disabled?: boolean;
        children?: React.ReactNode;
      };
      const label = extractNodeText(optProps.children).trim();
      const val =
        optProps.value !== undefined && optProps.value !== null
          ? String(optProps.value)
          : label;
      result.push({
        value: val,
        label: label || val,
        disabled: Boolean(optProps.disabled),
        group: groupName,
      });
    }
  });
  return result;
}

export interface SearchableSelectProps
  extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'children'> {
  children?: React.ReactNode;
  searchPlaceholder?: string;
}

export const SearchableSelect: React.FC<SearchableSelectProps> = ({
  children,
  value,
  defaultValue,
  onChange,
  disabled,
  className = '',
  name,
  id,
  title,
  required,
  searchPlaceholder = 'Buscar...',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [internalValue, setInternalValue] = useState<string>(
    defaultValue !== undefined ? String(defaultValue) : ''
  );
  const [menuStyle, setMenuStyle] = useState<React.CSSProperties>({});

  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const isControlled = value !== undefined;
  const currentValue = isControlled ? String(value ?? '') : internalValue;

  const options = useMemo(() => parseOptionsFromChildren(children), [children]);

  const updateMenuPosition = useCallback(() => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const openUpward = spaceBelow < 240 && spaceAbove > spaceBelow;
    const minW = Math.max(rect.width, 240);
    const maxLeft = Math.max(8, window.innerWidth - minW - 12);

    setMenuStyle({
      position: 'fixed',
      left: Math.min(rect.left, maxLeft),
      minWidth: rect.width,
      maxWidth: '24rem',
      top: openUpward ? undefined : rect.bottom + 4,
      bottom: openUpward ? window.innerHeight - rect.top + 4 : undefined,
      zIndex: 9999,
    });
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        !containerRef.current?.contains(target) &&
        !dropdownRef.current?.contains(target)
      ) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (!isOpen) {
      setSearchTerm('');
      return;
    }
    updateMenuPosition();
    setTimeout(() => inputRef.current?.focus(), 0);

    const handleReposition = () => updateMenuPosition();
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [isOpen, updateMenuPosition]);

  const selectedOption = useMemo(
    () => options.find((o) => o.value === currentValue) || options[0] || null,
    [options, currentValue]
  );

  const filteredOptions = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        o.value.toLowerCase().includes(q) ||
        (o.group && o.group.toLowerCase().includes(q))
    );
  }, [options, searchTerm]);

  const handleSelect = (opt: ParsedSelectOption) => {
    if (opt.disabled) return;
    if (!isControlled) {
      setInternalValue(opt.value);
    }
    if (onChange) {
      const syntheticEvent = {
        target: { value: opt.value, name: name || '', id: id || '' },
        currentTarget: { value: opt.value, name: name || '', id: id || '' },
      } as React.ChangeEvent<HTMLSelectElement>;
      onChange(syntheticEvent);
    }
    setIsOpen(false);
    setSearchTerm('');
  };

  const dropdownNode = isOpen ? (
    <div
      ref={dropdownRef}
      style={menuStyle}
      className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg shadow-xl overflow-hidden"
    >
      <div className="p-1.5 border-b border-neutral-200 dark:border-neutral-800 flex items-center gap-1.5 bg-neutral-50 dark:bg-neutral-950">
        <Search className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
        <input
          ref={inputRef}
          type="text"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setIsOpen(false);
            } else if (e.key === 'Enter' && filteredOptions.length > 0) {
              e.preventDefault();
              const firstEnabled = filteredOptions.find((o) => !o.disabled);
              if (firstEnabled) handleSelect(firstEnabled);
            }
          }}
          placeholder={searchPlaceholder}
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
        {filteredOptions.length === 0 ? (
          <div className="px-3 py-3 text-center text-xs text-neutral-400">
            Sin coincidencias para "{searchTerm}"
          </div>
        ) : (
          filteredOptions.map((opt, idx) => (
            <button
              key={`${opt.value}-${idx}`}
              type="button"
              disabled={opt.disabled}
              onClick={() => handleSelect(opt)}
              className={`w-full text-left px-3 py-2 text-xs transition-colors ${
                opt.disabled
                  ? 'opacity-40 cursor-not-allowed text-neutral-400'
                  : opt.value === currentValue
                    ? 'bg-sky-50 dark:bg-sky-950/40 font-semibold text-sky-700 dark:text-sky-300'
                    : 'text-neutral-800 dark:text-neutral-200 hover:bg-sky-50 dark:hover:bg-sky-950/40'
              }`}
            >
              {opt.group && (
                <span className="text-[10px] text-neutral-400 mr-1.5">[{opt.group}]</span>
              )}
              <span>{opt.label}</span>
            </button>
          ))
        )}
      </div>
    </div>
  ) : null;

  const isFullWidth = !className || /\bw-full\b/.test(className);

  return (
    <div ref={containerRef} className={`relative ${isFullWidth ? 'w-full' : 'inline-block w-auto'}`}>
      {required && (
        <input
          type="text"
          tabIndex={-1}
          aria-hidden="true"
          required
          value={currentValue}
          onChange={() => {}}
          className="sr-only"
        />
      )}
      <button
        ref={triggerRef}
        type="button"
        id={id}
        title={title}
        disabled={disabled}
        onClick={() => !disabled && setIsOpen((prev) => !prev)}
        className={`flex items-center justify-between gap-2 text-left rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
          disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
        } ${
          className ||
          'w-full px-3 py-2 text-xs bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 text-neutral-900 dark:text-neutral-100'
        }`}
      >
        <span className="truncate flex-1">
          {selectedOption ? selectedOption.label : 'Seleccionar...'}
        </span>
        <ChevronDown className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
      </button>

      {dropdownNode && typeof document !== 'undefined'
        ? createPortal(dropdownNode, document.body)
        : null}
    </div>
  );
};
