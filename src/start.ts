import { createStart } from '@tanstack/react-start'

/** An authenticated console: no route renders on the server. */
export const startInstance = createStart(() => ({ defaultSsr: false }))
