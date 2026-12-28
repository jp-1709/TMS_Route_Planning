/** Typed snake_case <-> camelCase for flat DocTypes, so master records need no hand-written mapper each. */
type CamelKey<S extends string> = S extends `${infer A}_${infer B}` ? `${A}${Capitalize<CamelKey<B>>}` : S
export type Camel<T> = { [K in keyof T as CamelKey<K & string>]: T[K] }

const toCamel = (k: string) => k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())
const toSnake = (k: string) => k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)
const rename = (o: object, by: (k: string) => string) => Object.fromEntries(Object.entries(o).map(([k, v]) => [by(k), v]))

export const camelDoc = <T extends object>(doc: T) => rename(doc, toCamel) as Camel<T>
export const snakeDoc = (model: object) => rename(model, toSnake)
export const camelFields = (fields: Record<string, string>) => rename(fields, toCamel) as Record<string, string>
