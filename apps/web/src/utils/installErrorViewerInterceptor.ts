import { toast } from 'sonner';
import { useErrorViewerStore } from '../stores/errorViewerStore';

let installed = false;

/**
 * Intercepta globalmente `toast.error` en toda la aplicación para mostrar
 * cualquier error o excepción en el Visor Global de Errores en lugar de un toast.
 */
export function installErrorViewerInterceptor() {
  if (installed) return;
  installed = true;

  (toast as any).error = (
    message: unknown,
    data?: { id?: string | number; description?: unknown },
  ) => {
    if (data?.id !== undefined) {
      toast.dismiss(data.id);
    }

    const msgText =
      typeof message === 'string'
        ? message
        : message instanceof Error
          ? message.message
          : message
            ? String(message)
            : 'Ha ocurrido un error inesperado.';

    const descText =
      typeof data?.description === 'string'
        ? data.description
        : data?.description
          ? String(data.description)
          : undefined;

    useErrorViewerStore.getState().showError({
      title: 'Error / Excepción',
      message: msgText,
      details: descText,
    });

    return data?.id ?? 'global-error-viewer';
  };
}
