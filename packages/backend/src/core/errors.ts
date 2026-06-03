export class HttpError extends Error {
  constructor(public statusCode: number, message: string) { super(message); }
}
export const Unauthorized = (m = 'No autenticado') => new HttpError(401, m);
export const Forbidden = (m = 'Sin permiso') => new HttpError(403, m);
export const NotFound = (m = 'No encontrado') => new HttpError(404, m);
export const BadRequest = (m = 'Solicitud inválida') => new HttpError(400, m);
export const Conflict = (m = 'Conflicto') => new HttpError(409, m);
