import { calendarItemSchema } from '@portail/shared';
import { z } from 'zod';

export const calendarSchema = z.object({ items: z.array(calendarItemSchema) });
