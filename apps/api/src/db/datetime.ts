/**
 * Convierte cualquier fecha (Date, ISO string, YYYY-MM-DD o undefined) al formato
 * MySQL DATETIME 'YYYY-MM-DD HH:MM:SS' para evitar errores ER_TRUNCATED_WRONG_VALUE.
 */
export function toMysqlDateTime(value?: Date | string | null): string {
  if (!value) {
    return new Date().toISOString().slice(0, 19).replace('T', ' ');
  }
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return new Date().toISOString().slice(0, 19).replace('T', ' ');
  }
  return date.toISOString().slice(0, 19).replace('T', ' ');
}

/**
 * Convierte cualquier fecha al formato MySQL DATE 'YYYY-MM-DD'.
 */
export function toMysqlDate(value?: Date | string | null): string {
  return toMysqlDateTime(value).slice(0, 10);
}
