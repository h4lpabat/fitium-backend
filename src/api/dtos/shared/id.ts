import { z } from 'zod';

/**
 * Parámetro `:id` de las rutas. Evita que un identificador con formato
 * inválido llegue al caso de uso y termine como error de base de datos.
 */
export const IdParamSchema = z.uuid({
  message: 'El identificador debe ser un UUID válido',
});

export type IdParamDto = z.infer<typeof IdParamSchema>;
