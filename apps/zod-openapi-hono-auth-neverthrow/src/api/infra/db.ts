import { env } from 'cloudflare:workers'
import { drizzle } from 'drizzle-orm/d1'

import { relations } from '@/db'

export const db = drizzle(env.DB, { relations })
