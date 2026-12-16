import { create } from 'zustand';

export interface ErrorViewerPayload {
  title?: string;
  message: string;
  details?: string;
  code?: string;
}

interface ErrorViewerState {
  isOpen: boolean;
  title: string;
  message: string;
  details: string | null;
  code: string | null;
  timestamp: string | null;
  showError: (payload: string | ErrorViewerPayload) => void;
  closeError: () => void;
}

function normalizeErrorPayload(payload: string | ErrorViewerPayload): {
  title: string;
  message: string;
  details: string | null;
  code: string | null;
} {
  if (typeof payload === 'string') {
    const trimmed = payload.trim() || 'Ha ocurrido un error inesperado.';
    // Si viene con detalles técnicos largos (ej. trazas, líneas múltiples o separador | ), separarlos
    const pipeIdx = trimmed.indexOf(' | ');
    if (pipeIdx > 0 && trimmed.length > 140) {
      return {
        title: 'Error / Excepción del Sistema',
        message: trimmed.slice(0, pipeIdx).trim(),
        details: trimmed.slice(pipeIdx + 3).trim(),
        code: null,
      };
    }
    const newlineIdx = trimmed.indexOf('\n');
    if (newlineIdx > 0) {
      return {
        title: 'Error / Excepción del Sistema',
        message: trimmed.slice(0, newlineIdx).trim(),
        details: trimmed.slice(newlineIdx + 1).trim() || null,
        code: null,
      };
    }
    if (trimmed.length > 220) {
      return {
        title: 'Error / Excepción del Sistema',
        message: `${trimmed.slice(0, 180).trim()}...`,
        details: trimmed,
        code: null,
      };
    }
    return {
      title: 'Error / Excepción del Sistema',
      message: trimmed,
      details: null,
      code: null,
    };
  }

  return {
    title: payload.title || 'Error / Excepción del Sistema',
    message: payload.message || 'Ha ocurrido un error inesperado.',
    details: payload.details?.trim() || null,
    code: payload.code || null,
  };
}

export const useErrorViewerStore = create<ErrorViewerState>((set) => ({
  isOpen: false,
  title: 'Error / Excepción del Sistema',
  message: '',
  details: null,
  code: null,
  timestamp: null,
  showError: (payload) => {
    const normalized = normalizeErrorPayload(payload);
    set({
      isOpen: true,
      title: normalized.title,
      message: normalized.message,
      details: normalized.details,
      code: normalized.code,
      timestamp: new Date().toLocaleString('es-VE'),
    });
  },
  closeError: () =>
    set({
      isOpen: false,
    }),
}));
