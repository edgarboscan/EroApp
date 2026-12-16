import React, { useState } from 'react';
import { AlertTriangle, Check, Copy, ChevronDown, ChevronRight } from 'lucide-react';
import { Modal } from './Modal';
import { useErrorViewerStore } from '../../stores/errorViewerStore';

export const GlobalErrorViewerModal: React.FC = () => {
  const { isOpen, title, message, details, code, timestamp, closeError } =
    useErrorViewerStore();
  const [copied, setCopied] = useState(false);
  const [showDetails, setShowDetails] = useState(true);

  if (!isOpen) return null;

  const handleCopy = async () => {
    const fullText = [
      `[${title}]`,
      code ? `Código: ${code}` : null,
      timestamp ? `Fecha: ${timestamp}` : null,
      `Mensaje: ${message}`,
      details ? `Detalle:\n${details}` : null,
    ]
      .filter(Boolean)
      .join('\n');

    try {
      await navigator.clipboard.writeText(fullText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignorar si clipboard no está disponible
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={closeError}
      title={title}
      subtitle={timestamp ? `Registrado el ${timestamp}` : undefined}
      icon={<AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400" />}
      size="lg"
      zIndex="z-[100000]"
      footer={
        <div className="flex items-center justify-between w-full gap-2">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-neutral-300 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 bg-white dark:bg-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-700 transition-colors cursor-pointer focus-visible:ring-2"
          >
            {copied ? (
              <>
                <Check className="w-4 h-4 text-emerald-600" />
                Copiado
              </>
            ) : (
              <>
                <Copy className="w-4 h-4" />
                Copiar detalle
              </>
            )}
          </button>
          <button
            type="button"
            onClick={closeError}
            className="px-4 py-2 text-xs font-semibold rounded-lg bg-red-600 hover:bg-red-700 text-white transition-colors cursor-pointer focus-visible:ring-2"
          >
            Cerrar
          </button>
        </div>
      }
    >
      <div className="space-y-3">
        {code && (
          <div className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-mono font-semibold bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-700">
            Código: {code}
          </div>
        )}

        <div className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 text-sm text-red-800 dark:text-red-200 leading-relaxed break-words">
          {message}
        </div>

        {details && (
          <div className="border border-neutral-200 dark:border-neutral-800 rounded-lg overflow-hidden">
            <button
              type="button"
              onClick={() => setShowDetails((v) => !v)}
              className="w-full flex items-center justify-between px-3 py-2 text-xs font-semibold text-neutral-700 dark:text-neutral-300 bg-neutral-50 dark:bg-neutral-800/70 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
            >
              <span>Detalle técnico de la excepción</span>
              {showDetails ? (
                <ChevronDown className="w-4 h-4" />
              ) : (
                <ChevronRight className="w-4 h-4" />
              )}
            </button>
            {showDetails && (
              <pre className="p-3 text-xs font-mono text-neutral-700 dark:text-neutral-300 bg-white dark:bg-neutral-900 max-h-56 overflow-y-auto whitespace-pre-wrap break-all">
                {details}
              </pre>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
};
