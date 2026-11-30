/** Sous-ensemble du logger pino utilisé par les adaptateurs (facilite les tests). */
export interface AdapterLogger {
  info(obj: object, msg?: string): void;
  warn(obj: object, msg?: string): void;
}
