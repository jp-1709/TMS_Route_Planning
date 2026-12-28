import { z } from 'zod/mini'

export interface FrappeDoc {
  name: string
  owner?: string
  creation?: string
  modified?: string
  docstatus?: 0 | 1 | 2
}

export const CARGO_TYPES = ['Frozen', 'Chiller', 'Ambient', 'Dry', 'Packaging'] as const
export type CargoType = (typeof CARGO_TYPES)[number]

export interface Page<T> {
  rows: T[]
  total: number
  next_cursor?: string | null
}

export type FilterOp = '=' | '!=' | 'in' | 'not in' | '>' | '<' | '>=' | '<=' | 'between' | 'is' | 'overlaps'
/** `overlaps` matches when a multi-value field shares any value with the list, e.g. cargo types. */
export type FilterCondition = readonly [op: FilterOp, value: string | number | readonly (string | number)[]]
export type FilterValue = string | number | FilterCondition

export interface ListParams {
  start?: number
  page_length?: number
  cursor?: string
  search?: string
  filters?: Record<string, FilterValue>
  order_by?: string
}

export const frappeDocShape = {
  name: z.string(),
  owner: z.optional(z.string()),
  creation: z.optional(z.string()),
  modified: z.optional(z.string()),
  docstatus: z.optional(z.literal([0, 1, 2])),
}
export const cargoTypeSchema = z.enum(CARGO_TYPES)
